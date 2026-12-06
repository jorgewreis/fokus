#!/usr/bin/env bash
# Backup e restauração de teste do banco fokus_dev do DEV do Fokus Law (REI-534).
#
# Modos:
#   criar-conta    (root, uma vez) cria fokus_backup com SELECT, SHOW VIEW, LOCK TABLES,
#                  EVENT e TRIGGER em fokus_dev, mais a leitura das rotinas (SHOW_ROUTINE no MySQL,
#                  SELECT em mysql.proc no MariaDB). TRIGGER serve só para o mysqldump
#                  incluir os gatilhos de auditoria. Não há DROP, ALTER, CREATE, INSERT,
#                  UPDATE ou DELETE. A conta da aplicação (fokus_app) não recebe nada disso.
#   backup         (conta fokus_backup, credenciais em shared/backup.env) gera um dump
#                  comprimido com checksum em backups/ e remove os mais antigos que
#                  LAW_BACKUP_RETENTION_DAYS (padrão 14).
#   restaurar-teste (root, interativo) restaura o último dump num banco temporário
#                  fokus_restore_check, compara tabelas, contagens, gatilhos e rotinas com
#                  fokus_dev e apaga o temporário. Não toca em fokus_dev.
#
# Uso (no servidor):
#   sudo bash deploy/law-dev/backup-dev-database.sh criar-conta
#   bash deploy/law-dev/backup-dev-database.sh backup
#   sudo bash deploy/law-dev/backup-dev-database.sh restaurar-teste
#
# Senhas são lidas sem eco, nunca vão em argumentos de processo nem são exibidas.
set -euo pipefail

SITE_USER="${LAW_SITE_USER:-law-fokus}"
BASE="${LAW_DEV_BASE:-/home/${SITE_USER}/law-modulo}"
BACKUP_DIR="${BASE}/backups"
DB_NAME="fokus_dev"
RESTORE_DB="fokus_restore_check"
BACKUP_USER="fokus_backup"
RETENTION_DAYS="${LAW_BACKUP_RETENTION_DAYS:-14}"
MIN_PASSWORD_LENGTH=24
HOSTS=("localhost" "127.0.0.1")

die() { echo "ERRO: $*" >&2; exit 1; }
command -v mysql >/dev/null 2>&1 || die "cliente mysql não encontrado."
command -v mysqldump >/dev/null 2>&1 || die "mysqldump não encontrado."

# Arquivo temporário de opções do cliente, modo 600, removido ao sair.
make_cnf() { # $1=usuário $2=senha; porta e host fixos em TCP 127.0.0.1
  local cnf
  cnf="$(mktemp)"
  chmod 600 "$cnf"
  printf '[client]\nprotocol=TCP\nhost=127.0.0.1\nport=3306\nuser=%s\npassword=%s\n' "$1" "$2" >"$cnf"
  printf '%s' "$cnf"
}

sql_escape() {
  local value="$1"
  value="${value//\\/\\\\}"
  value="${value//\'/\'\'}"
  printf '%s' "$value"
}

read_password() {
  local label="$1" first second
  read -rsp "Senha para ${label} (mínimo ${MIN_PASSWORD_LENGTH} caracteres): " first; echo >&2
  read -rsp "Repita a senha para ${label}: " second; echo >&2
  [[ "$first" == "$second" ]] || die "as senhas de ${label} não conferem."
  (( ${#first} >= MIN_PASSWORD_LENGTH )) || die "senha de ${label} com menos de ${MIN_PASSWORD_LENGTH} caracteres."
  printf '%s' "$first"
}

modo_criar_conta() {
  [[ "$(id -u)" -eq 0 ]] || die "rode como root."
  local root_pw="" root_cnf sql="" pw grants_out line
  read -rsp "Senha do root do MySQL (vazia se o acesso for pelo socket): " root_pw; echo >&2
  if [[ -n "$root_pw" ]]; then root_cnf="$(make_cnf root "$root_pw")"; else
    root_cnf="$(mktemp)"; chmod 600 "$root_cnf"; printf '[client]\nprotocol=TCP\nhost=127.0.0.1\nport=3306\nuser=root\n' >"$root_cnf"; fi
  trap 'rm -f "${root_cnf:-}"' EXIT
  mysql --defaults-extra-file="$root_cnf" -e 'SELECT 1;' >/dev/null || die "não foi possível conectar como root."

  if mysql --defaults-extra-file="$root_cnf" --batch --skip-column-names -e \
      "SELECT COUNT(*) FROM mysql.user WHERE User='${BACKUP_USER}' AND Host IN ('localhost','127.0.0.1');" | grep -q '^[12]$'; then
    echo "Conta ${BACKUP_USER} já existe em pelo menos um host; a senha atual será mantida."
  else
    pw="$(read_password "$BACKUP_USER")"
    for host in "${HOSTS[@]}"; do
      sql+="CREATE USER IF NOT EXISTS '${BACKUP_USER}'@'${host}' IDENTIFIED BY '$(sql_escape "$pw")';"$'\n'
    done
    pw=""
  fi
  for host in "${HOSTS[@]}"; do
    sql+="GRANT SELECT, SHOW VIEW, LOCK TABLES, EVENT, TRIGGER ON \`${DB_NAME}\`.* TO '${BACKUP_USER}'@'${host}';"$'\n'
  done
  # Sem privilégio sobre rotinas, o mysqldump omite procedimentos e funções sem erro.
  # MariaDB lê as rotinas em mysql.proc; MySQL 8 usa o privilégio dinâmico SHOW_ROUTINE (somente leitura de definições).
  if mysql --defaults-extra-file="$root_cnf" --batch --skip-column-names -e 'SELECT VERSION();' | grep -qi mariadb; then
    routine_grant="GRANT SELECT ON mysql.proc TO"
  else
    routine_grant="GRANT SHOW_ROUTINE ON *.* TO"
  fi
  for host in "${HOSTS[@]}"; do
    sql+="${routine_grant} '${BACKUP_USER}'@'${host}';"$'\n'
  done
  sql+="FLUSH PRIVILEGES;"$'\n'
  printf '%s' "$sql" | mysql --defaults-extra-file="$root_cnf"
  sql=""

  echo "Conferindo privilégios de ${BACKUP_USER}..."
  problems=0
  for host in "${HOSTS[@]}"; do
    grants_out="$(mysql --defaults-extra-file="$root_cnf" --batch --skip-column-names -e "SHOW GRANTS FOR '${BACKUP_USER}'@'${host}';")"
    while IFS= read -r line; do
      [[ -z "$line" ]] && continue
      if printf '%s' "$line" | grep -Eq 'DROP|ALTER|CREATE|INSERT|UPDATE|DELETE|GRANT OPTION|ALL PRIVILEGES'; then
        echo "ATENÇÃO: privilégio proibido em ${BACKUP_USER}@${host}: ${line}" >&2
        problems=1
      fi
    done <<< "$grants_out"
  done
  rm -f "$root_cnf"; trap - EXIT
  [[ "$problems" -eq 0 ]] || die "revogue o excedente com REVOKE e rode de novo."
  echo "Conta ${BACKUP_USER} criada e conferida. Crie shared/backup.env com LAW_BACKUP_USER=${BACKUP_USER} e a senha, modo 600."
}

modo_backup() {
  local env_file="${BASE}/shared/backup.env" cnf stamp tmp final
  [[ -f "$env_file" ]] || die "${env_file} ausente."
  [[ "$(stat -c '%a' "$env_file")" == "600" ]] || die "${env_file} deve ter modo 600."
  local user pw
  user="$(grep -E '^LAW_BACKUP_USER=' "$env_file" | cut -d= -f2-)"
  pw="$(grep -E '^LAW_BACKUP_PASSWORD=' "$env_file" | cut -d= -f2-)"
  [[ -n "$user" && -n "$pw" ]] || die "LAW_BACKUP_USER e LAW_BACKUP_PASSWORD são obrigatórios em backup.env."

  install -d -m 700 "$BACKUP_DIR"
  cnf="$(make_cnf "$user" "$pw")"; pw=""
  trap 'rm -f "${cnf:-}" "${tmp:-}"' EXIT
  stamp="$(date -u +%Y%m%d-%H%M%S)"
  tmp="${BACKUP_DIR}/.${DB_NAME}-${stamp}.partial"
  final="${BACKUP_DIR}/${DB_NAME}-${stamp}.sql.gz"

  # --single-transaction dispensa bloqueio das tabelas em InnoDB; --no-tablespaces evita
  # exigir PROCESS; --triggers e --routines incluem gatilhos de auditoria e rotinas.
  mysqldump --defaults-extra-file="$cnf" --single-transaction --no-tablespaces \
    --routines --events --triggers --hex-blob --default-character-set=utf8mb4 \
    "$DB_NAME" | gzip -9 >"$tmp"
  mv "$tmp" "$final"
  chmod 600 "$final"
  (cd "$BACKUP_DIR" && sha256sum "$(basename "$final")" >"$(basename "$final").sha256" && chmod 600 "$(basename "$final").sha256")
  rm -f "$cnf"; trap - EXIT

  find "$BACKUP_DIR" -maxdepth 1 -name "${DB_NAME}-*.sql.gz" -mtime "+${RETENTION_DAYS}" -print -delete \
    | sed 's/^/Removido por retenção: /' || true
  find "$BACKUP_DIR" -maxdepth 1 -name "${DB_NAME}-*.sql.gz.sha256" -mtime "+${RETENTION_DAYS}" -delete || true
  echo "Backup gerado: ${final} ($(du -h "$final" | cut -f1)), checksum em ${final}.sha256."
}

modo_restaurar_teste() {
  [[ "$(id -u)" -eq 0 ]] || die "rode como root."
  [[ "$RESTORE_DB" != "$DB_NAME" ]] || die "o banco temporário não pode ser o banco do módulo."
  local latest root_pw="" root_cnf table src_count dst_count src_triggers dst_triggers src_routines dst_routines errors=0 q
  latest="$(ls -1t "${BACKUP_DIR}/${DB_NAME}-"*.sql.gz 2>/dev/null | head -1 || true)"
  [[ -n "$latest" ]] || die "nenhum backup em ${BACKUP_DIR}."
  (cd "$BACKUP_DIR" && sha256sum -c "$(basename "$latest").sha256" >/dev/null) || die "checksum do backup não confere."
  echo "Último backup verificado por checksum: $(basename "$latest")"

  read -rsp "Senha do root do MySQL (vazia se o acesso for pelo socket): " root_pw; echo >&2
  if [[ -n "$root_pw" ]]; then root_cnf="$(make_cnf root "$root_pw")"; else
    root_cnf="$(mktemp)"; chmod 600 "$root_cnf"; printf '[client]\nprotocol=TCP\nhost=127.0.0.1\nport=3306\nuser=root\n' >"$root_cnf"; fi
  root_pw=""
  trap 'mysql --defaults-extra-file="${root_cnf:-}" -e "DROP DATABASE IF EXISTS \`${RESTORE_DB}\`;" >/dev/null 2>&1 || true; rm -f "${root_cnf:-}"' EXIT

  q() { mysql --defaults-extra-file="$root_cnf" --batch --skip-column-names -e "$1"; }
  q "DROP DATABASE IF EXISTS \`${RESTORE_DB}\`; CREATE DATABASE \`${RESTORE_DB}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
  gunzip -c "$latest" | mysql --defaults-extra-file="$root_cnf" "$RESTORE_DB"

  while IFS= read -r table; do
    [[ -z "$table" ]] && continue
    src_count="$(q "SELECT COUNT(*) FROM \`${DB_NAME}\`.\`${table}\`;")"
    dst_count="$(q "SELECT COUNT(*) FROM \`${RESTORE_DB}\`.\`${table}\`;")"
    if [[ "$src_count" != "$dst_count" ]]; then echo "DIVERGÊNCIA em ${table}: ${src_count} x ${dst_count}" >&2; errors=$((errors + 1)); fi
  done < <(q "SELECT table_name FROM information_schema.tables WHERE table_schema='${DB_NAME}' AND table_type='BASE TABLE';")

  src_triggers="$(q "SELECT COUNT(*) FROM information_schema.triggers WHERE trigger_schema='${DB_NAME}';")"
  dst_triggers="$(q "SELECT COUNT(*) FROM information_schema.triggers WHERE trigger_schema='${RESTORE_DB}';")"
  src_routines="$(q "SELECT COUNT(*) FROM information_schema.routines WHERE routine_schema='${DB_NAME}';")"
  dst_routines="$(q "SELECT COUNT(*) FROM information_schema.routines WHERE routine_schema='${RESTORE_DB}';")"
  [[ "$src_triggers" == "$dst_triggers" ]] || { echo "DIVERGÊNCIA em gatilhos: ${src_triggers} x ${dst_triggers}" >&2; errors=$((errors + 1)); }
  [[ "$src_routines" == "$dst_routines" ]] || { echo "DIVERGÊNCIA em rotinas: ${src_routines} x ${dst_routines}" >&2; errors=$((errors + 1)); }

  q "DROP DATABASE \`${RESTORE_DB}\`;"
  rm -f "$root_cnf"; trap - EXIT
  [[ "$errors" -eq 0 ]] || die "restauração de teste com ${errors} divergência(s)."
  echo "Restauração de teste concluída: tabelas, contagens, gatilhos (${src_triggers}) e rotinas (${src_routines}) conferem. Banco temporário removido."
}

case "${1:-}" in
  criar-conta) modo_criar_conta ;;
  backup) modo_backup ;;
  restaurar-teste) modo_restaurar_teste ;;
  *) die "uso: $0 {criar-conta|backup|restaurar-teste}" ;;
esac
