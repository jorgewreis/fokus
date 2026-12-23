#!/usr/bin/env bash
# Gera backup lógico de um banco do Fokus Law: o DEV por padrão, ou o de uma assinatura pelo wrapper dela (REI-534, REI-927).
#
# Conta usada: fokus_backup, criada pelo administrador com somente leitura:
#   SELECT, SHOW VIEW, LOCK TABLES, TRIGGER, EVENT (sem INSERT, UPDATE, DELETE, DROP, ALTER).
# Rotinas (procedures e functions) não entram no backup: o MySQL exige ALTER ROUTINE para
# mostrar sua definição, privilégio que permitiria também DROP. O projeto cria gatilhos
# (migração 022), não rotinas; se rotinas passarem a existir, revisar esta decisão.
# Nenhuma das contas da aplicação (fokus_app) ou das migrações (fokus_migr) é usada aqui.
#
# Credenciais: arquivo /root/.fokus-backup.cnf (dono root, modo 600), no formato de opções do cliente.
# Fica fora do alcance do usuário do site: a conta fokus_backup tem TRIGGER, que permite
# remover os gatilhos de auditoria (migração 022), então a credencial não pode estar onde
# a aplicação lê.
#   [client]
#   user=fokus_backup
#   password=...
#   host=127.0.0.1
#   port=3306
# A senha nunca entra na linha de comando nem é impressa.
#
# Saída: /var/backups/fokus-law/fokus_dev-AAAAMMDD-HHMMSS.sql.gz e .sha256 (dono root, modo 600),
# fora do alcance do usuário do site. Retenção: apaga backups com mais de RETENTION_DAYS dias.
#
# Uso, como root (por exemplo, por um timer do systemd): bash backup-dev-database.sh
set -euo pipefail

DB_NAME="${DB_NAME:-fokus_dev}"  # a produção passa o próprio banco pelo ambiente do timer
CNF="${BACKUP_CNF:-/root/.fokus-backup.cnf}"
OUT_DIR="${BACKUP_DIR:-/var/backups/fokus-law}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

die() { echo "ERRO: $*" >&2; exit 1; }

command -v mysqldump >/dev/null 2>&1 || die "mysqldump não encontrado."
[[ "$(id -u)" -eq 0 ]] || die "rode como root."
[[ -r "$CNF" ]] || die "arquivo de credenciais ausente ou ilegível: ${CNF}."

install -d -m 700 "$OUT_DIR"
stamp="$(date -u +%Y%m%d-%H%M%S)"
file="${OUT_DIR}/${DB_NAME}-${stamp}.sql.gz"
tmp="${file}.partial"
trap 'rm -f "$tmp"' EXIT

# --single-transaction: snapshot consistente sem bloquear as tabelas InnoDB.
# --no-tablespaces: dispensa o privilégio PROCESS, que a conta de backup não tem.
# --set-gtid-purged=OFF: o restore independe de GTID do servidor de origem.
# --set-gtid-purged existe só no MySQL; o MariaDB usa outra opção e não a aceita.
gtid_opt=""
dump_help="$(mysqldump --help 2>/dev/null || true)"
if grep -q -- '--set-gtid-purged' <<<"$dump_help"; then
  gtid_opt="--set-gtid-purged=OFF"
fi
# MySQL 8.4 com caching_sha2_password: a primeira autenticação de uma conta por TCP sem SSL
# exige a chave pública do servidor. Sem a opção, a conta nova falha com erro 2061.
pubkey_opt=""
if grep -q -- '--get-server-public-key' <<<"$dump_help"; then
  pubkey_opt="--get-server-public-key"
fi

( umask 077
  # shellcheck disable=SC2086
  mysqldump --defaults-extra-file="$CNF" \
    --single-transaction --events --triggers \
    --no-tablespaces $gtid_opt $pubkey_opt --hex-blob \
    --default-character-set=utf8mb4 \
    --databases "$DB_NAME" \
  | gzip -9 > "$tmp"
)

[[ -s "$tmp" ]] || die "dump vazio; backup descartado."
# Só vale como backup o arquivo íntegro que chegou ao fim (o mysqldump encerra com esta linha).
gzip -t "$tmp" || die "arquivo corrompido; backup descartado."
gzip -dc "$tmp" | tail -n 1 | grep -q '^-- Dump completed' || die "dump incompleto; backup descartado."
mv "$tmp" "$file"
( cd "$OUT_DIR" && sha256sum "$(basename "$file")" > "$(basename "$file").sha256" )
chmod 600 "$file" "$file.sha256"

removed=0
while IFS= read -r old; do
  rm -f -- "$old" "$old.sha256"
  removed=$((removed + 1))
done < <(find "$OUT_DIR" -maxdepth 1 -name "${DB_NAME}-*.sql.gz" -mtime +"$RETENTION_DAYS" -print)

echo "Backup concluído: ${file} ($(stat -c %s "$file") bytes). Antigos removidos: ${removed}."
echo "Teste de restauração: restore-dev-database.sh ${file} ${DB_NAME}_restore_ensaio"
