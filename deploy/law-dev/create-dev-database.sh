#!/usr/bin/env bash
# Cria o banco fokus_dev e as contas do DEV do módulo Fokus Law (REI-534).
#
#   fokus_migr: ALL no banco fokus_dev. Usada só pelas migrações (cria tabelas e gatilhos).
#   fokus_app:  somente SELECT, INSERT, UPDATE, DELETE no banco fokus_dev.
#               Sem DROP, ALTER, CREATE, INDEX, REFERENCES ou TRIGGER.
#
# Idempotente: reexecutar não recria o banco, não troca senhas de contas que já
# existem e reaplica os privilégios. Se uma conta já tiver privilégio além do
# previsto, o script para e mostra o que revogar, sem alterar nada.
#
# Segurança: as senhas são lidas do terminal sem eco. Não são passadas em argumentos
# de processo nem gravadas em arquivo. A senha do root do MySQL vai por um descritor
# temporário, não por argumento. O SQL segue por stdin do cliente mysql.
#
# Uma assinatura (produção) usa LAW_ENV=<sufixo>: banco fokus_<sufixo> e contas fokus_migr_<sufixo> e fokus_app_<sufixo>,
# separados do DEV e das demais (REI-927). Exemplo: LAW_ENV=prod bash create-dev-database.sh
#
# Uso (no servidor, como root):
#   bash /root/create-dev-database.sh  (ou sudo bash deploy/law-dev/create-dev-database.sh)
set -euo pipefail

LAW_ENV="${LAW_ENV:-}"
[[ -z "$LAW_ENV" || ( "$LAW_ENV" =~ ^[a-z][a-z0-9]{1,11}$ && "$LAW_ENV" != dev ) ]] \
  || { echo "ERRO: LAW_ENV deve ter de 2 a 12 letras minúsculas ou números, começar por letra e não ser 'dev' (o DEV é sem LAW_ENV)." >&2; exit 1; }
DB_NAME="fokus_${LAW_ENV:-dev}"
MIGR_USER="fokus_migr${LAW_ENV:+_$LAW_ENV}"
APP_USER="fokus_app${LAW_ENV:+_$LAW_ENV}"
# O cliente TCP da aplicação usa 127.0.0.1; o localhost cobre conexões por socket.
HOSTS=("localhost" "127.0.0.1")
MIN_PASSWORD_LENGTH=24

die() {
  echo "ERRO: $*" >&2
  exit 1
}

command -v mysql >/dev/null 2>&1 || die "cliente mysql não encontrado."

# Senha do root do MySQL, lida sem eco. Vazia significa acesso pelo socket do sistema.
ROOT_PW=""
read -rsp "Senha do usuário root do MySQL (deixe vazia se o acesso for pelo socket): " ROOT_PW
echo >&2

# Valor entre aspas no arquivo de opções: senhas com #, aspas ou barra invertida continuam válidas.
option_escape() { local v="${1//\\/\\\\}"; printf '%s' "${v//\"/\\\"}"; }

# Executa o cliente mysql como root por TCP em 127.0.0.1: neste servidor o root existe
# como 'root'@'127.0.0.1' (não há root@localhost). A senha, se houver, entra por um
# descritor temporário, fora da linha de comando.
mysql_admin() {
  if [[ -n "$ROOT_PW" ]]; then
    # --defaults-file, sempre a primeira opção, faz valer só esta senha, e não a de um /root/.my.cnf.
    # Sem TLS, o FLUSH PRIVILEGES abaixo faz o MySQL 8 exigir de novo a chave pública (erro 2061); "loose-" é
    # ignorado por clientes que não têm a opção.
    mysql --defaults-file=<(printf '[client]\nuser=root\npassword="%s"\nloose-get-server-public-key\n' "$(option_escape "$ROOT_PW")") \
      --protocol=TCP -h 127.0.0.1 --batch --skip-column-names "$@"
  else
    mysql --protocol=TCP -h 127.0.0.1 --batch --skip-column-names "$@"
  fi
}

# Executa SQL como root. O SQL vai por stdin.
run_sql() {
  printf '%s\n' "$1" | mysql_admin
}

# Escapa um valor para uso dentro de literal SQL entre aspas simples.
sql_escape() {
  local value="$1"
  value="${value//\\/\\\\}"
  value="${value//\'/\'\'}"
  printf '%s' "$value"
}

# Lê uma senha duas vezes, sem eco, e valida o tamanho mínimo.
read_password() {
  local label="$1" first second
  read -rsp "Senha para ${label} (mínimo ${MIN_PASSWORD_LENGTH} caracteres): " first
  echo >&2
  read -rsp "Repita a senha para ${label}: " second
  echo >&2
  [[ "$first" == "$second" ]] || die "as senhas de ${label} não conferem."
  (( ${#first} >= MIN_PASSWORD_LENGTH )) || die "senha de ${label} com menos de ${MIN_PASSWORD_LENGTH} caracteres."
  printf '%s' "$first"
}

account_exists() {
  local user="$1" host="$2"
  local count
  count="$(run_sql "SELECT COUNT(*) FROM mysql.user WHERE User = '${user}' AND Host = '${host}';")"
  [[ "$count" -gt 0 ]]
}

# Verdadeiro se a conta falta em pelo menos um dos hosts previstos.
account_missing_somewhere() {
  local user="$1" host
  for host in "${HOSTS[@]}"; do
    if ! account_exists "$user" "$host"; then
      return 0
    fi
  done
  return 1
}

echo "Conferindo acesso administrativo ao MySQL..."
run_sql "SELECT 1;" >/dev/null || die "não foi possível conectar como administrador. Confira a senha do root."

echo "Criando o banco ${DB_NAME}, se ainda não existir..."
run_sql "CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"

# Cria as contas que faltam. Contas existentes mantêm a senha atual.
migr_password=""
app_password=""
if account_missing_somewhere "$MIGR_USER"; then
  migr_password="$(read_password "$MIGR_USER")"
else
  echo "Conta ${MIGR_USER} já existe nos hosts previstos; a senha atual será mantida."
fi
if account_missing_somewhere "$APP_USER"; then
  app_password="$(read_password "$APP_USER")"
else
  echo "Conta ${APP_USER} já existe nos hosts previstos; a senha atual será mantida."
fi

sql=""
for host in "${HOSTS[@]}"; do
  if [[ -n "$migr_password" ]]; then
    sql+="CREATE USER IF NOT EXISTS '${MIGR_USER}'@'${host}' IDENTIFIED BY '$(sql_escape "$migr_password")';"$'\n'
  fi
  if [[ -n "$app_password" ]]; then
    sql+="CREATE USER IF NOT EXISTS '${APP_USER}'@'${host}' IDENTIFIED BY '$(sql_escape "$app_password")';"$'\n'
  fi
done
if [[ -n "$sql" ]]; then
  printf '%s' "$sql" | mysql_admin
fi
# Limpa as senhas da memória do script assim que não forem mais necessárias.
migr_password=""
app_password=""
sql=""

echo "Aplicando privilégios..."
grants=""
for host in "${HOSTS[@]}"; do
  grants+="GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${MIGR_USER}'@'${host}';"$'\n'
  grants+="GRANT SELECT, INSERT, UPDATE, DELETE ON \`${DB_NAME}\`.* TO '${APP_USER}'@'${host}';"$'\n'
done
printf '%s' "$grants" | mysql_admin
printf 'FLUSH PRIVILEGES;\n' | mysql_admin

echo "Conferindo privilégios com SHOW GRANTS..."
problems=0
for host in "${HOSTS[@]}"; do
  echo "-- ${MIGR_USER}@${host}"
  migr_grants="$(run_sql "SHOW GRANTS FOR '${MIGR_USER}'@'${host}';")"
  echo "$migr_grants"
  # Numa assinatura, a conta de migração só pode enxergar o próprio banco.
  if [[ -n "$LAW_ENV" ]] && grep -vE "^GRANT USAGE ON \*\.\* TO |^GRANT ALL PRIVILEGES ON \`${DB_NAME}\`\.\* TO " <<<"$migr_grants"; then
    echo "ATENÇÃO: privilégio fora de ${DB_NAME} para ${MIGR_USER}@${host} (linha acima)." >&2
    problems=1
  fi

  echo "-- ${APP_USER}@${host}"
  app_grants="$(run_sql "SHOW GRANTS FOR '${APP_USER}'@'${host}';")"
  echo "$app_grants"

  # Só são aceitas duas linhas: USAGE global (sem privilégio) e o conjunto
  # SELECT, INSERT, UPDATE, DELETE sobre o banco do ambiente. Qualquer outra linha
  # (DROP, ALTER, TRIGGER, ALL, privilégio global ou GRANT OPTION) faz o script parar.
  expected_db_line="GRANT SELECT, INSERT, UPDATE, DELETE ON \`${DB_NAME}\`.* TO "
  found_db_line=0
  while IFS= read -r line; do
    [[ -z "$line" ]] && continue
    case "$line" in
      "GRANT USAGE ON *.* TO "*) ;;
      "${expected_db_line}"*) found_db_line=1 ;;
      *)
        echo "ATENÇÃO: linha inesperada para ${APP_USER}@${host}: ${line}" >&2
        problems=1
        ;;
    esac
  done <<< "$app_grants"
  if [[ "$found_db_line" -ne 1 ]]; then
    echo "ATENÇÃO: ${APP_USER}@${host} sem o conjunto esperado sobre ${DB_NAME}." >&2
    problems=1
  fi
done

echo "Estado do binlog (informativo):"
run_sql "SELECT CONCAT('log_bin=', @@log_bin, ' log_bin_trust_function_creators=', @@log_bin_trust_function_creators);"
echo "Se log_bin=1 e log_bin_trust_function_creators=0, a migração 022 precisa desse ajuste ou de conta privilegiada (ver README)."

if [[ "$problems" -ne 0 ]]; then
  die "privilégios de ${APP_USER} ou ${MIGR_USER} saíram do previsto. Revogue o excedente com REVOKE antes de continuar. Nenhuma senha foi exibida."
fi

ROOT_PW=""
echo "Concluído. Banco ${DB_NAME} e contas ${MIGR_USER} e ${APP_USER} conferidos. Nenhuma senha foi exibida."
