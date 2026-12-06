#!/usr/bin/env bash
# Cria ou atualiza a conta fokus_backup no MySQL do DEV e grava /root/.fokus-backup.cnf (REI-534).
# Executado como root pelo wrapper fokus-law-provision-backup. A senha é gerada aqui e nunca exibida.
# Cada execução gira a senha: o arquivo de credenciais é reescrito junto com a conta.
set -euo pipefail

ADMIN_CNF=/root/.fokus-restore-admin.cnf
BACKUP_CNF=/root/.fokus-backup.cnf
[[ "$(id -u)" -eq 0 ]] || { echo "ERRO: rode como root." >&2; exit 1; }
[[ -s "$ADMIN_CNF" ]] || { echo "ERRO: ${ADMIN_CNF} ausente; rode install-ops.sh." >&2; exit 1; }

pw="$(openssl rand -base64 36 | tr -d '/+=\n' | cut -c1-40)"
[[ "${#pw}" -ge 32 ]] || { echo "ERRO: falha ao gerar a senha." >&2; exit 1; }

mysql --defaults-extra-file="$ADMIN_CNF" <<SQL
CREATE USER IF NOT EXISTS 'fokus_backup'@'127.0.0.1' IDENTIFIED BY '${pw}';
ALTER USER 'fokus_backup'@'127.0.0.1' IDENTIFIED BY '${pw}';
GRANT SELECT, SHOW VIEW, LOCK TABLES, TRIGGER, EVENT ON \`fokus_dev\`.* TO 'fokus_backup'@'127.0.0.1';
SQL

( umask 077
  printf '[client]\nuser=fokus_backup\npassword=%s\nhost=127.0.0.1\nport=3306\n' "$pw" >"$BACKUP_CNF"
)
chown root:root "$BACKUP_CNF"
chmod 600 "$BACKUP_CNF"
pw=""
echo "Conta fokus_backup provisionada; ${BACKUP_CNF} gravado (modo 600). Nenhuma senha foi exibida."
