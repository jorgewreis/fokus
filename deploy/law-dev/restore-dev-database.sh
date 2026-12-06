#!/usr/bin/env bash
# Restaura um backup do fokus_dev em um banco de destino e confere a restauração (REI-534).
#
# Uso (como root, no servidor; a senha do administrador fica em arquivo temporário de modo 600):
#   bash restore-dev-database.sh <arquivo.sql.gz> <banco_destino>
#
# Regras de segurança:
#   - O banco de destino não pode ser fokus_dev: a restauração nunca sobrescreve o DEV.
#   - O destino tem de começar por fokus_dev_restore_ (ensaio), para evitar apontar a
#     restauração para o banco de outro sistema.
#   - Antes de carregar, o destino é recriado do zero: é descartado somente o banco de ensaio.
#   - Depois da carga, o script compara o número de tabelas e de gatilhos com a origem e informa
#     o resultado. Não apaga o banco de ensaio: isso é decisão de quem testa.
set -euo pipefail

ADMIN_CNF="${ADMIN_CNF:-/root/.fokus-restore-admin.cnf}"
dump="${1:-}"
target="${2:-}"

die() { echo "ERRO: $*" >&2; exit 1; }

[[ -n "$dump" && -n "$target" ]] || die "uso: restore-dev-database.sh <arquivo.sql.gz> <banco_destino>"
[[ -r "$dump" ]] || die "backup não encontrado: ${dump}"
[[ "$target" != "fokus_dev" ]] || die "o destino não pode ser fokus_dev."
[[ "$target" == fokus_dev_restore_* ]] || die "o destino deve começar por fokus_dev_restore_."
[[ "$target" =~ ^[a-z0-9_]+$ ]] || die "nome de banco inválido."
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

echo "Recriando o banco de ensaio ${target}..."
admin -e "DROP DATABASE IF EXISTS \`${target}\`; CREATE DATABASE \`${target}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"

echo "Carregando o backup no banco ${target}..."
# O dump foi gerado com --databases fokus_dev; reescrevemos o nome do banco para o destino.
gzip -dc "$dump" \
  | sed -e "s/^CREATE DATABASE .*;/CREATE DATABASE IF NOT EXISTS \`${target}\`;/" \
        -e "s/^USE \`fokus_dev\`;/USE \`${target}\`;/" \
  | admin "$target"

count_objects() {
  local db="$1"
  admin -e "SELECT
      (SELECT COUNT(*) FROM information_schema.TABLES  WHERE TABLE_SCHEMA='${db}' AND TABLE_TYPE='BASE TABLE'),
      (SELECT COUNT(*) FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA='${db}');"
}

src_dump_db="$(gzip -dc "$dump" | grep -m1 -o '^USE `[^`]*`' | sed 's/^USE `//; s/`$//' || true)"
src_db="${src_dump_db:-fokus_dev}"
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

echo "Ensaio concluído. Banco ${target} mantido para inspeção; descarte-o quando não for mais necessário."
