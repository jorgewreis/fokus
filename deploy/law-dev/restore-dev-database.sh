#!/usr/bin/env bash
# Restaura um backup do Law (DEV ou assinatura) em um banco de ensaio e confere a restauração (REI-534, REI-927).
#
# Uso (como root, no servidor; a senha do administrador fica em arquivo temporário de modo 600):
#   bash restore-dev-database.sh <arquivo.sql.gz> <banco_destino>
#
# Regras de segurança:
#   - O destino tem de ser um banco de ensaio, fokus_<ambiente>_restore_<nome>: nunca o DEV, uma assinatura
#     nem o banco de outro sistema.
#   - O dump traz o nome do banco de origem (CREATE DATABASE e USE). Essas linhas são retiradas, seja qual for a
#     origem, e a carga só começa se não sobrar nenhuma outra: do contrário o ensaio escreveria por cima do banco real.
#   - Antes de carregar, o destino é recriado do zero: é descartado somente o banco de ensaio.
#   - Depois da carga, o script compara o número de tabelas e de gatilhos com a origem e informa
#     o resultado. O banco de ensaio fica para inspeção; com DROP_AFTER=1 (dados reais) é apagado ao fim, também se falhar.
set -euo pipefail

ADMIN_CNF="${ADMIN_CNF:-/root/.fokus-restore-admin.cnf}"
dump="${1:-}"
target="${2:-}"

die() { echo "ERRO: $*" >&2; exit 1; }

[[ -n "$dump" && -n "$target" ]] || die "uso: restore-dev-database.sh <arquivo.sql.gz> <banco_destino>"
[[ -r "$dump" ]] || die "backup não encontrado: ${dump}"
[[ "$target" =~ ^fokus_[a-z0-9]+_restore_[a-z0-9_]+$ ]] || die "o destino deve ser um banco de ensaio: fokus_<ambiente>_restore_<nome>."
[[ -r "$ADMIN_CNF" ]] || die "arquivo do administrador ausente: ${ADMIN_CNF} (modo 600, [client] user/password/host/port)."
command -v mysql >/dev/null 2>&1 || die "cliente mysql não encontrado."

sha="${dump}.sha256"
if [[ -r "$sha" ]]; then
  ( cd "$(dirname "$dump")" && sha256sum -c --status "$(basename "$sha")" ) || die "checksum não confere."
  echo "Checksum do backup conferido."
else
  die "arquivo de checksum ausente: ${sha}."
fi

# Mesmo caso do backup: MySQL 8.4 com caching_sha2_password por TCP sem SSL precisa da chave pública.
pubkey_opt=""
client_help="$(mysql --help 2>/dev/null || true)"
if grep -q -- '--get-server-public-key' <<<"$client_help"; then
  pubkey_opt="--get-server-public-key"
fi
admin() { mysql --defaults-extra-file="$ADMIN_CNF" $pubkey_opt --batch --skip-column-names "$@"; }

# Retira do dump as linhas que escolhem o banco. No mysqldump elas ocupam a linha inteira, e quebras de linha dentro dos
# dados vêm escapadas (\n), então um texto gravado por alguém nunca aparece no começo de uma linha.
bare_dump() {
  gzip -dc "$dump" | sed -e '/^CREATE DATABASE .*;$/d' -e '/^USE `[^`]*`;$/d'
}
gzip -t "$dump" || die "backup corrompido."
sources="$(gzip -dc "$dump" | sed -n 's/^USE `\([^`]*\)`;$/\1/p' | sort -u)"
[[ "$sources" =~ ^fokus_[a-z0-9]+$ ]] || die "o backup precisa conter exatamente um banco fokus_<ambiente>; encontrado: ${sources:-nenhum}."
src_db="$sources"
leftover="$(bare_dump | grep -ciE '^[[:space:]]*(/\*![0-9]*[[:space:]]*)?(USE[[:space:]]|(CREATE|DROP|ALTER)[[:space:]]+(DATABASE|SCHEMA))' || true)"
[[ "$leftover" == 0 ]] || die "o backup escolhe outro banco no meio do arquivo; nada foi carregado."

if [[ "${DROP_AFTER:-0}" == 1 ]]; then
  trap 'admin -e "DROP DATABASE IF EXISTS \`${target}\`;" && echo "Banco de ensaio ${target} apagado."' EXIT
fi

echo "Recriando o banco de ensaio ${target}..."
admin -e "DROP DATABASE IF EXISTS \`${target}\`; CREATE DATABASE \`${target}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"

echo "Carregando o backup no banco ${target}..."
bare_dump | admin "$target"

count_objects() {
  local db="$1"
  admin -e "SELECT
      (SELECT COUNT(*) FROM information_schema.TABLES  WHERE TABLE_SCHEMA='${db}' AND TABLE_TYPE='BASE TABLE'),
      (SELECT COUNT(*) FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA='${db}');"
}

restored="$(count_objects "$target")"
echo "Restaurado (tabelas, gatilhos): ${restored}"

# Comparação com o banco de origem só quando ele ainda existe no servidor.
if admin -e "SELECT 1 FROM information_schema.SCHEMATA WHERE SCHEMA_NAME='${src_db}';" | grep -q 1; then
  origin="$(count_objects "$src_db")"
  echo "Origem (${src_db}) (tabelas, gatilhos): ${origin}"
  if [[ "$restored" == "$origin" ]]; then
    echo "Restauração conferida: contagens iguais."
  else
    die "contagens diferentes da origem; o ensaio falhou."
  fi
else
  echo "Banco de origem ${src_db} não existe no momento; comparação com a origem não feita."
fi

[[ "${DROP_AFTER:-0}" == 1 ]] || echo "Banco ${target} mantido para inspeção; descarte-o quando não for mais necessário."
echo "Ensaio concluído."
