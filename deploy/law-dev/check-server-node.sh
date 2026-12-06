#!/usr/bin/env bash
# Verificação somente leitura do servidor para o DEV do Fokus Law (REI-534).
# Não altera nada: não cria contas, não grava arquivos e não imprime segredos.
# Confere: versão do Node, PM2 e systemd, portas, espaço, permissões dos .env,
# separação entre o banco do módulo e os bancos da Vara e os privilégios da conta fokus_app.
#
# Uso (no servidor, como root ou como o usuário do site):
#   bash deploy/law-dev/check-server-node.sh
# Variável opcional: LAW_VARA_DB_NAMES="ios1vcrime rei105_smoke" (bancos do site atual, que não podem ser usados).
set -uo pipefail

SITE_USER="${LAW_SITE_USER:-law-fokus}"
BASE="${LAW_DEV_BASE:-/home/${SITE_USER}/law-modulo}"
DB_NAME="fokus_dev"
VARA_DB_NAMES="${LAW_VARA_DB_NAMES:-}"
failures=0
warnings=0

ok()   { echo "[ok]    $*"; }
warn() { echo "[aviso] $*"; warnings=$((warnings + 1)); }
fail() { echo "[falha] $*"; failures=$((failures + 1)); }

echo "== Node.js e processos"
if command -v node >/dev/null 2>&1; then
  NODE_V="$(node -p 'process.versions.node')"
  if node -e '
    const [maj, min] = process.versions.node.split(".").map(Number);
    const ok = (maj === 22 && min >= 11) || (maj === 24 && min >= 11) || maj >= 26;
    process.exit(ok ? 0 : 1);
  '; then
    ok "Node ${NODE_V} atende a faixa do piloto (^22.11 || ^24.11 || >=26)."
  else
    fail "Node ${NODE_V} fora da faixa do piloto (^22.11 || ^24.11 || >=26)."
  fi
else
  fail "node não encontrado no PATH."
fi

if command -v pm2 >/dev/null 2>&1; then
  ok "PM2 $(pm2 -v 2>/dev/null) disponível."
else
  warn "PM2 não encontrado no PATH deste usuário (pode estar só no usuário ${SITE_USER})."
fi

if command -v systemctl >/dev/null 2>&1; then
  if systemctl is-enabled "pm2-${SITE_USER}" >/dev/null 2>&1; then
    ok "pm2-${SITE_USER} habilitado no systemd (reinício automático)."
  else
    warn "pm2-${SITE_USER} não está habilitado no systemd."
  fi
else
  fail "systemd não disponível."
fi

echo "== Portas e recursos"
for port in 3400 3401; do
  if ss -ltn 2>/dev/null | awk '{print $4}' | grep -q ":${port}$"; then
    ok "porta ${port} em escuta (processo do módulo ou de outro serviço; confira com ss -ltnp)."
  else
    warn "porta ${port} sem escuta; normal antes do primeiro deploy."
  fi
done
echo "Memória livre: $(free -m 2>/dev/null | awk '/Mem:/ {print $7" MB disponíveis de "$2" MB"}')"
echo "Disco livre em /: $(df -h / | awk 'NR==2 {print $4" de "$2}')"

echo "== Arquivos de segredo (somente permissões e existência)"
if [[ -d "$BASE/shared" ]]; then
  for f in api.env migrate.env web.env; do
    p="$BASE/shared/$f"
    if [[ ! -e "$p" ]]; then
      warn "${f} ausente em ${BASE}/shared."
      continue
    fi
    mode="$(stat -c '%a' "$p")"
    if [[ "$mode" == "600" ]]; then ok "${f} com modo 600."; else fail "${f} com modo ${mode} (esperado 600)."; fi
  done
  if [[ -f "$BASE/shared/api.env" ]]; then
    db_in_env="$(grep -E '^LAW_DATABASE_NAME=' "$BASE/shared/api.env" | cut -d= -f2-)"
    if [[ "$db_in_env" == "$DB_NAME" ]]; then ok "banco do módulo é ${DB_NAME}."; else fail "LAW_DATABASE_NAME=${db_in_env} (esperado ${DB_NAME})."; fi
    for vara_db in $VARA_DB_NAMES; do
      if [[ "$db_in_env" == "$vara_db" ]]; then fail "o módulo aponta para o banco da Vara (${vara_db})."; fi
    done
  fi
else
  warn "${BASE}/shared não existe; rode deploy/law-dev/prepare-server.sh antes."
fi

echo "== Privilégios da conta fokus_app (sem DROP, ALTER, TRIGGER)"
APP_ENV="$BASE/shared/api.env"
if [[ -f "$APP_ENV" ]] && command -v mysql >/dev/null 2>&1; then
  cnf="$(mktemp)"
  chmod 600 "$cnf"
  trap 'rm -f "$cnf"' EXIT
  {
    echo "[client]"
    echo "protocol=TCP"
    echo "host=127.0.0.1"
    grep -E '^LAW_DATABASE_(USER|PASSWORD|PORT)=' "$APP_ENV" | sed -E 's/^LAW_DATABASE_USER=/user=/; s/^LAW_DATABASE_PASSWORD=/password=/; s/^LAW_DATABASE_PORT=/port=/'
  } >"$cnf"
  if grants="$(mysql --defaults-extra-file="$cnf" --batch --skip-column-names -e 'SHOW GRANTS FOR CURRENT_USER();' 2>/dev/null)"; then
    bad="$(printf '%s\n' "$grants" | grep -E 'DROP|ALTER|TRIGGER|ALL PRIVILEGES|CREATE|INDEX|REFERENCES|GRANT OPTION' || true)"
    if [[ -n "$bad" ]]; then
      fail "fokus_app tem privilégio proibido:"; printf '%s\n' "$bad"
    else
      ok "fokus_app sem DROP, ALTER, TRIGGER, CREATE, INDEX, REFERENCES e GRANT OPTION."
    fi
    if printf '%s\n' "$grants" | grep -q "ON \`${DB_NAME}\`"; then
      ok "privilégios de fokus_app restritos a ${DB_NAME}."
    else
      warn "não encontrei privilégio sobre ${DB_NAME} para fokus_app."
    fi
  else
    fail "não consegui conectar com fokus_app (confira host, porta e senha em api.env, sem exibi-la)."
  fi
  rm -f "$cnf"
  trap - EXIT
else
  warn "conferência de privilégios pulada (api.env ou cliente mysql ausente)."
fi

echo "== Resultado"
echo "Falhas: ${failures}. Avisos: ${warnings}."
[[ "$failures" -eq 0 ]]
