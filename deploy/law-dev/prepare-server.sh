#!/usr/bin/env bash
# Prepara o servidor do DEV do módulo Fokus Law (REI-534): pastas, PM2 e arquivos de segredos.
# Idempotente: não sobrescreve arquivos .env que já existem. Segredos são gerados aqui e nunca exibidos.
# As senhas das contas do MySQL são lidas sem eco. Uso, como root: bash prepare-server.sh
set -euo pipefail

# Parâmetros por ambiente (REI-688, REI-927). O DEV usa os padrões; cada assinatura passa os próprios valores, e o script
# recusa os do DEV. Exemplo, a produção em law.fokuscloud.com.br:
#   LAW_ENV=prod SITE_USER=law-fokus-prod WEB_ORIGIN=https://law.fokuscloud.com.br CLOUD_ISSUER=https://www.fokuscloud.com.br \
#   API_PORT=3411 WEB_PORT=3410 bash prepare-server.sh
# Banco, contas e nomes no PM2 vêm de LAW_ENV (fokus_prod, fokus_app_prod, fokus_migr_prod, fokus-law-api-prod).
# Só com o ok explícito do Jorge; não há staging (decisão de 13/12/2026).
LAW_ENV="${LAW_ENV:-}"
[[ -z "$LAW_ENV" || ( "$LAW_ENV" =~ ^[a-z][a-z0-9]{1,11}$ && "$LAW_ENV" != dev ) ]] \
  || { echo "ERRO: LAW_ENV deve ter de 2 a 12 letras minúsculas ou números, começar por letra e não ser 'dev' (o DEV é sem LAW_ENV)." >&2; exit 1; }
if [[ -n "$LAW_ENV" ]]; then
  for name in SITE_USER WEB_ORIGIN CLOUD_ISSUER API_PORT WEB_PORT; do
    [[ -n "${!name:-}" ]] || { echo "ERRO: com LAW_ENV, informe ${name}." >&2; exit 1; }
  done
fi
SITE_USER="${SITE_USER:-law-fokus}"
BASE="${BASE:-/home/${SITE_USER}/law-modulo}"
DB_NAME="${DB_NAME:-fokus_${LAW_ENV:-dev}}"
APP_USER="fokus_app${LAW_ENV:+_$LAW_ENV}"
MIGR_USER="fokus_migr${LAW_ENV:+_$LAW_ENV}"
WEB_ORIGIN="${WEB_ORIGIN:-https://law.ios1vcrime.com.br}"
CLOUD_ISSUER="${CLOUD_ISSUER:-https://dev.fokuscloud.com.br}"
API_PORT="${API_PORT:-3401}"
WEB_PORT="${WEB_PORT:-3400}"
CLOUD_AUDIENCE="${CLOUD_AUDIENCE:-fokus-law-web}"
MIN=24

die() { echo "ERRO: $*" >&2; exit 1; }
[[ "$(id -u)" -eq 0 ]] || die "rode como root."
if [[ -n "$LAW_ENV" ]]; then
  # Nada do DEV pode entrar numa assinatura: usuário, banco, endereço, emissor e portas são só dela.
  [[ "$SITE_USER" != law-fokus && "$BASE" != /home/law-fokus/* ]] || die "a assinatura precisa de usuário e pasta próprios."
  [[ "$DB_NAME" == "fokus_${LAW_ENV}" ]] || die "o banco da assinatura é fokus_${LAW_ENV}."
  [[ "$WEB_ORIGIN" =~ ^https://[a-z0-9.-]+$ && "$WEB_ORIGIN" != https://law.ios1vcrime.com.br ]] || die "WEB_ORIGIN deve ser o endereço https da assinatura, sem barra final."
  [[ "$CLOUD_ISSUER" =~ ^https://[a-z0-9.-]+$ && "$CLOUD_ISSUER" != https://dev.* ]] || die "CLOUD_ISSUER deve ser o Fokus Cloud de produção, sem barra final."
  [[ "$API_PORT" =~ ^[0-9]{4,5}$ && "$WEB_PORT" =~ ^[0-9]{4,5}$ && "$API_PORT" != "$WEB_PORT" ]] || die "portas inválidas."
  for port in "$API_PORT" "$WEB_PORT"; do [[ "$port" != 3400 && "$port" != 3401 ]] || die "as portas 3400 e 3401 são do DEV."; done
fi
id "$SITE_USER" >/dev/null 2>&1 || die "usuário ${SITE_USER} não existe."
command -v openssl >/dev/null || die "openssl não encontrado."

# Sem entrada: npm, PM2 ou sudo poderiam consumir as senhas quando elas chegam por pipe (site-producao.sh).
as_site() { sudo -u "$SITE_USER" -H bash -lc "$1" </dev/null; }

echo "Verificando Node e npm do usuário ${SITE_USER}..."
as_site 'command -v node && node -v && command -v npm' || die "Node/npm indisponível para ${SITE_USER}."

if ! as_site 'command -v pm2' >/dev/null 2>&1; then
  echo "Instalando o PM2 para ${SITE_USER}..."
  as_site 'npm install -g pm2' >/dev/null
fi
as_site 'pm2 -v'

# Rotação dos logs do PM2 (REI-694): sem ela, out.log e error.log crescem até encher o disco do VPS.
echo "Instalando/configurando o pm2-logrotate..."
as_site 'pm2 install pm2-logrotate' >/dev/null
as_site 'pm2 set pm2-logrotate:max_size 20M && pm2 set pm2-logrotate:retain 14 && pm2 set pm2-logrotate:compress true && pm2 set pm2-logrotate:rotateInterval "0 0 * * *"' >/dev/null

echo "Criando pastas em ${BASE}..."
install -d -o "$SITE_USER" -g "$SITE_USER" -m 755 "$BASE" "$BASE/releases"
install -d -o "$SITE_USER" -g "$SITE_USER" -m 700 "$BASE/shared"

read_pw() {
  local a b
  read -rsp "Senha da conta $1 do MySQL (a mesma definida no script do banco): " a; echo >&2
  read -rsp "Repita: " b; echo >&2
  [[ "$a" == "$b" ]] || die "senhas não conferem."
  (( ${#a} >= MIN )) || die "senha curta."
  printf '%s' "$a"
}

write_secret_file() { # $1=arquivo; conteúdo em stdin
  local f="$BASE/shared/$1"
  if [[ -e "$f" ]]; then echo "Já existe $1; mantido."; cat >/dev/null; return; fi
  ( umask 077; cat >"$f" )
  chown "$SITE_USER:$SITE_USER" "$f"; chmod 600 "$f"
  echo "Criado $1 (modo 600)."
}

need_new=0
for f in api.env migrate.env; do [[ -e "$BASE/shared/$f" ]] || need_new=1; done
app_pw=""; migr_pw=""
if [[ "$need_new" -eq 1 ]]; then
  app_pw="$(read_pw "$APP_USER")"
  migr_pw="$(read_pw "$MIGR_USER")"
fi

if [[ -n "$app_pw" ]]; then
  write_secret_file api.env <<ENV
LAW_DATABASE_HOST=127.0.0.1
LAW_DATABASE_PORT=3306
LAW_DATABASE_NAME=${DB_NAME}
LAW_DATABASE_USER=${APP_USER}
LAW_DATABASE_PASSWORD=${app_pw}
LAW_CPF_IDENTITY_SECRET=$(openssl rand -base64 48)
LAW_CSRF_SECRET=$(openssl rand -base64 48)
CORS_ORIGIN=${WEB_ORIGIN}
CLOUD_OIDC_ISSUER=${CLOUD_ISSUER}
CLOUD_OIDC_AUDIENCE=${CLOUD_AUDIENCE}
LAW_TRUST_PROXY=loopback
LAW_COOKIE_SITE=strict
# Avisos por e-mail (REI-692): preencha e descomente; veja deploy/law-dev/README.md.
# LAW_MESSAGING_MODE=live
# LAW_MESSAGING_COURT_AUTHORIZATION=confirmed
# SMTP_HOST=
# SMTP_PORT=465
# SMTP_USER=suporte@fokuscloud.com.br
# SMTP_PASSWORD=
# SMTP_FROM=Fokus Law <suporte@fokuscloud.com.br>
ENV
fi
if [[ -n "$migr_pw" ]]; then
  write_secret_file migrate.env <<ENV
LAW_DATABASE_HOST=127.0.0.1
LAW_DATABASE_PORT=3306
LAW_DATABASE_NAME=${DB_NAME}
LAW_DATABASE_USER=${MIGR_USER}
LAW_DATABASE_PASSWORD=${migr_pw}
ENV
fi
app_pw=""; migr_pw=""

write_secret_file web.env <<ENV
CLOUD_OIDC_ISSUER=${CLOUD_ISSUER}
CLOUD_OIDC_CLIENT_ID=fokus-law-web
CLOUD_OIDC_REDIRECT_URI=${WEB_ORIGIN}/auth/callback
LAW_API_INTERNAL_URL=http://127.0.0.1:${API_PORT}
LAW_WEB_POST_LOGIN_URL=${WEB_ORIGIN}/
ENV

# Ambiente no PM2 (REI-688): o DEV usa os padrões (sem sufixo, portas 3401/3400). Cada assinatura no mesmo servidor tem
# LAW_PM2_SUFFIX (igual a LAW_ENV) e portas próprias; os nomes viram fokus-law-api-<sufixo> e fokus-law-web-<sufixo>.
if [[ -n "$LAW_ENV" ]]; then
  write_secret_file deploy.env <<ENV
LAW_PM2_SUFFIX=${LAW_ENV}
LAW_API_PORT=${API_PORT}
LAW_WEB_PORT=${WEB_PORT}
ENV
else
  write_secret_file deploy.env <<ENV
# LAW_PM2_SUFFIX=
# LAW_API_PORT=3401
# LAW_WEB_PORT=3400
ENV
fi

echo "Estado final (sem conteúdo dos arquivos):"
ls -la "$BASE" "$BASE/shared"
echo "Concluído. Nenhum segredo foi exibido."
