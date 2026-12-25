#!/usr/bin/env bash
# Cria ou atualiza a conta fokus_backup no MySQL do DEV e grava /root/.fokus-backup.cnf (REI-534).
# Com LAW_ENV=<sufixo> (assinatura): conta fokus_backup_<sufixo>, só no banco fokus_<sufixo>, em /root/.fokus-backup-<sufixo>.cnf.
# Executado como root pelo wrapper fokus-law-provision-backup. A senha é gerada aqui e nunca exibida.
# Cada execução gira a senha: o arquivo de credenciais é reescrito junto com a conta.
set -euo pipefail

ADMIN_CNF=/root/.fokus-restore-admin.cnf
LAW_ENV="${LAW_ENV:-}"
[[ -z "$LAW_ENV" || ( "$LAW_ENV" =~ ^[a-z][a-z0-9]{1,11}$ && "$LAW_ENV" != dev ) ]] \
  || { echo "ERRO: LAW_ENV deve ter de 2 a 12 letras minúsculas ou números, começar por letra e não ser 'dev' (o DEV é sem LAW_ENV)." >&2; exit 1; }
BACKUP_CNF="/root/.fokus-backup${LAW_ENV:+-$LAW_ENV}.cnf"
DB_NAME="fokus_${LAW_ENV:-dev}"
BACKUP_USER="fokus_backup${LAW_ENV:+_$LAW_ENV}"
[[ "$(id -u)" -eq 0 ]] || { echo "ERRO: rode como root." >&2; exit 1; }
[[ -s "$ADMIN_CNF" ]] || { echo "ERRO: ${ADMIN_CNF} ausente; rode install-ops.sh." >&2; exit 1; }

pw="$(openssl rand -base64 36 | tr -d '/+=\n' | cut -c1-40)"
[[ "${#pw}" -ge 32 ]] || { echo "ERRO: falha ao gerar a senha." >&2; exit 1; }

# --defaults-file: só este arquivo vale. Um .my.cnf antigo do root não pode trocar a senha.
mysql --defaults-file="$ADMIN_CNF" <<SQL
CREATE USER IF NOT EXISTS '${BACKUP_USER}'@'127.0.0.1' IDENTIFIED BY '${pw}';
ALTER USER '${BACKUP_USER}'@'127.0.0.1' IDENTIFIED BY '${pw}';
GRANT SELECT, SHOW VIEW, LOCK TABLES, TRIGGER, EVENT ON \`${DB_NAME}\`.* TO '${BACKUP_USER}'@'127.0.0.1';
SQL

( umask 077
  printf '[client]\nuser=%s\npassword=%s\nhost=127.0.0.1\nport=3306\n' "$BACKUP_USER" "$pw" >"$BACKUP_CNF"
)
chown root:root "$BACKUP_CNF"
chmod 600 "$BACKUP_CNF"
pw=""
echo "Conta ${BACKUP_USER} provisionada; ${BACKUP_CNF} gravado (modo 600). Nenhuma senha foi exibida."
