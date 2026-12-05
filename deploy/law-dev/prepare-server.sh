#!/usr/bin/env bash
# Prepara o servidor do DEV do módulo Fokus Law (REI-534): pastas, PM2 e arquivos de segredos.
# Idempotente: não sobrescreve arquivos .env que já existem. Segredos são gerados aqui e nunca exibidos.
# As senhas das contas do MySQL são lidas sem eco. Uso, como root: bash prepare-server.sh
set -euo pipefail

SITE_USER="law-fokus"
BASE="/home/${SITE_USER}/law-modulo"
DB_NAME="fokus_dev"
MIN=24

die() { echo "ERRO: $*" >&2; exit 1; }
[[ "$(id -u)" -eq 0 ]] || die "rode como root."
id "$SITE_USER" >/dev/null 2>&1 || die "usuário ${SITE_USER} não existe."
command -v openssl >/dev/null || die "openssl não encontrado."

as_site() { sudo -u "$SITE_USER" -H bash -lc "$1"; }

echo "Verificando Node e npm do usuário ${SITE_USER}..."
as_site 'command -v node && node -v && command -v npm' || die "Node/npm indisponível para ${SITE_USER}."

if ! as_site 'command -v pm2' >/dev/null 2>&1; then
  echo "Instalando o PM2 para ${SITE_USER}..."
  as_site 'npm install -g pm2' >/dev/null
fi
as_site 'pm2 -v'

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
  app_pw="$(read_pw fokus_app)"
  migr_pw="$(read_pw fokus_migr)"
fi

if [[ -n "$app_pw" ]]; then
  write_secret_file api.env <<ENV
LAW_DATABASE_HOST=127.0.0.1
LAW_DATABASE_PORT=3306
LAW_DATABASE_NAME=${DB_NAME}
LAW_DATABASE_USER=fokus_app
LAW_DATABASE_PASSWORD=${app_pw}
LAW_CPF_IDENTITY_SECRET=$(openssl rand -base64 48)
LAW_CSRF_SECRET=$(openssl rand -base64 48)
CORS_ORIGIN=https://law.fokuscloud.com.br
LAW_COOKIE_SITE=cross-site-embed
LAW_LEGACY_BRIDGE_ENABLED=true
LAW_LEGACY_BRIDGE_ISSUER=urn:ios1vcrime:legado-dev
LAW_LEGACY_BRIDGE_SECRET=$(openssl rand -base64 48)
LAW_LEGACY_BRIDGE_ORIGIN=https://dev.ios1vcrime.com.br
LAW_LEGACY_BRIDGE_TOTP_URL=https://law.fokuscloud.com.br/auth/totp
LAW_TOTP_ENCRYPTION_KEY=$(openssl rand -base64 32)
LAW_TOTP_ISSUER_LABEL=Fokus Vara DEV
ENV
fi
if [[ -n "$migr_pw" ]]; then
  write_secret_file migrate.env <<ENV
LAW_DATABASE_HOST=127.0.0.1
LAW_DATABASE_PORT=3306
LAW_DATABASE_NAME=${DB_NAME}
LAW_DATABASE_USER=fokus_migr
LAW_DATABASE_PASSWORD=${migr_pw}
ENV
fi
app_pw=""; migr_pw=""

write_secret_file web.env <<ENV
LAW_LEGACY_LOGIN_URL=https://dev.ios1vcrime.com.br/frame.php?page=fokusexpedicoes
ENV

echo "Estado final (sem conteúdo dos arquivos):"
ls -la "$BASE" "$BASE/shared"
echo "Concluído. Nenhum segredo foi exibido."
