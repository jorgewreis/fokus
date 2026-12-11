#!/usr/bin/env bash
# Instalação mínima do Fokus Cloud em dev.fokuscloud.com.br (só login, MFA e OIDC), para o
# login do módulo Fokus no DEV da Vara (REI-559/560). Rodar como root no VPS:
#   bash install-cloud-dev.sh            instala ou atualiza o Cloud (código da branch develop)
#   bash install-cloud-dev.sh conta      cria ou atualiza a sua conta de teste no Cloud
#   bash install-cloud-dev.sh email      liga o envio real de e-mail (SMTP da Hostinger) no Cloud DEV
#   bash install-cloud-dev.sh modulo     aponta o módulo (law.ios1vcrime.com.br) para este Cloud
# Fica de fora, de propósito: Lead (PostgreSQL), filas, agendador e pagamentos.
# E-mail: o .env nasce com MAIL_MAILER=log (nada sai); o subcomando 'email' liga o SMTP real e é idempotente.
# Nenhum segredo é exibido; o .env e a chave do OIDC ficam com modo 600 na conta do site.
set -euo pipefail
MODE="${1:-instalar}"
SITE_USER=fokuscloud-dev
HOME_DIR="/home/$SITE_USER"
SITE="$HOME_DIR/htdocs/dev.fokuscloud.com.br"
REPO="$HOME_DIR/fokus"
APP="$REPO/apps/cloud"
KEY_DIR="$HOME_DIR/oidc"
ISSUER=https://dev.fokuscloud.com.br
CLIENT_ID=fokus-law-web
REDIRECT_URI=https://law.ios1vcrime.com.br/auth/callback
LAW_SHARED=/home/law-fokus/law-modulo/shared
PHP=php8.5   # mesma versão do pool PHP-FPM do site no CloudPanel
DB_NAME=fokuscloud_dev
DB_USER=fokuscloud_dev

[ "$(id -u)" -eq 0 ] || { echo "ERRO: rode como root." >&2; exit 1; }
as_site() { su - "$SITE_USER" -s /bin/bash -c "$1"; }
artisan() { as_site "cd '$APP' && $PHP artisan $1"; }

instalar() {
  command -v "$PHP" >/dev/null || { echo "ERRO: $PHP não encontrado." >&2; exit 1; }
  read -rsp "Senha do root do MySQL do servidor: " P; echo
  root_sql() { mysql --defaults-extra-file=<(printf '[client]\nuser=root\npassword=%s\n' "$P") --protocol=TCP -h 127.0.0.1 --batch --skip-column-names -e "$1"; }
  root_sql 'SELECT 1;' >/dev/null

  echo "1/7 Código (develop, sem histórico)"
  if [ -d "$REPO/.git" ]; then
    as_site "cd '$REPO' && git fetch -q --depth 1 origin develop && git reset -q --hard FETCH_HEAD"
  else
    as_site "git clone -q --depth 1 -b develop https://github.com/jorgewreis/fokus.git '$REPO'"
  fi
  as_site "cd '$REPO' && git log --oneline -1"

  # O repositório não versiona storage/; o Laravel precisa destas pastas para iniciar.
  as_site "cd '$APP' && mkdir -p storage/app/public storage/framework/cache/data storage/framework/sessions storage/framework/views storage/logs bootstrap/cache"

  echo "2/7 Banco $DB_NAME e conta $DB_USER (só em 127.0.0.1)"
  local env_file="$APP/.env" dbpw
  if [ -f "$env_file" ]; then
    dbpw="$(grep -m1 '^DB_PASSWORD=' "$env_file" | cut -d= -f2-)"
  else
    dbpw="$(openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | cut -c1-32)"
  fi
  root_sql "CREATE DATABASE IF NOT EXISTS \`$DB_NAME\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '$DB_USER'@'127.0.0.1' IDENTIFIED BY '$dbpw';
ALTER USER '$DB_USER'@'127.0.0.1' IDENTIFIED BY '$dbpw';
GRANT ALL PRIVILEGES ON \`$DB_NAME\`.* TO '$DB_USER'@'127.0.0.1';"
  unset P

  echo "3/7 Chave RSA do OIDC"
  install -d -m 700 -o "$SITE_USER" -g "$SITE_USER" "$KEY_DIR"
  if [ ! -f "$KEY_DIR/private.pem" ]; then
    as_site "umask 077 && openssl genpkey -quiet -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out '$KEY_DIR/private.pem'"
  fi
  chmod 600 "$KEY_DIR/private.pem"

  echo "4/7 Arquivo .env"
  if [ ! -f "$env_file" ]; then
    as_site "umask 077 && cat > '$env_file'" <<ENV
APP_NAME="Fokus Cloud DEV"
APP_ENV=production
APP_KEY=
APP_DEBUG=false
APP_URL=$ISSUER
APP_LOCALE=pt_BR
APP_FALLBACK_LOCALE=pt_BR
LOG_CHANNEL=single
LOG_LEVEL=info
DB_CONNECTION=mysql
DB_HOST=127.0.0.1
DB_PORT=3306
DB_DATABASE=$DB_NAME
DB_USERNAME=$DB_USER
DB_PASSWORD=$dbpw
SESSION_DRIVER=database
SESSION_LIFETIME=120
SESSION_ENCRYPT=true
SESSION_SECURE_COOKIE=true
CACHE_STORE=database
QUEUE_CONNECTION=sync
FILESYSTEM_DISK=local
MAIL_MAILER=log
LEAD_DB_ENABLED=false
LEAD_METRICS_DB_ENABLED=false
FOKUS_OIDC_ISSUER=$ISSUER
FOKUS_OIDC_CLIENT_ID=$CLIENT_ID
FOKUS_OIDC_REDIRECT_URI=$REDIRECT_URI
FOKUS_OIDC_PRIVATE_KEY_PATH=$KEY_DIR/private.pem
FOKUS_OIDC_KEY_ID=fokus-cloud-dev-2026-12
ENV
  fi
  chmod 600 "$env_file"
  unset dbpw

  echo "5/7 Dependências PHP (sem pacotes de desenvolvimento)"
  as_site "cd '$APP' && $PHP /usr/local/bin/composer install --no-dev --optimize-autoloader --no-interaction --no-progress"
  grep -q '^APP_KEY=base64:' "$env_file" || artisan "key:generate --force"

  echo "6/7 Migrações e cache de configuração"
  artisan "migrate --force"
  # O shell do Fokus Law serve cópias dos assets com o SHA-256 no nome; sem esta geração, o DEV serve a versão antiga.
  if command -v node >/dev/null 2>&1; then
    as_site "cd '$APP' && node tools/generate-fokus-law-assets.mjs"
  else
    echo "Aviso: Node.js não encontrado; os assets do shell do Fokus Law não foram regenerados."
  fi
  artisan "config:cache -q"

  echo "7/7 Raiz pública do site aponta para o Cloud"
  if [ ! -L "$SITE/public" ]; then
    mv "$SITE/public" "$SITE/public.placeholder-$(date +%Y%m%d%H%M%S)"
    ln -s "$APP/public" "$SITE/public"
    chown -h "$SITE_USER:$SITE_USER" "$SITE/public"
  fi
  echo "Pronto. Falta, no CloudPanel: tirar a senha HTTP do site e liberar /.well-known/openid-configuration."
}

email() { # liga o SMTP real (Hostinger) no .env do Cloud DEV; a senha é lida sem eco e nunca aparece na linha de comando
  local env_file="$APP/.env" stamp; stamp="$(date +%Y%m%d%H%M%S)"
  [ -f "$env_file" ] || { echo "ERRO: $env_file não existe; rode 'instalar' antes." >&2; exit 1; }
  local user="${MAIL_USER:-suporte@fokuscloud.com.br}" pw
  read -rsp "Senha da caixa $user (a mesma do hPanel): " pw; echo
  [ -n "$pw" ] || { echo "ERRO: senha vazia." >&2; exit 1; }
  case "$pw" in *\'*) echo "ERRO: a senha não pode conter aspas simples (')." >&2; exit 1 ;; esac
  cp -p "$env_file" "$env_file.bak-$stamp"
  # O .env pertence à conta do site; os valores passam por variáveis de ambiente (nunca pelo ps).
  M_USER="$user" M_PW="$pw" M_ENV="$env_file" su "$SITE_USER" -s /bin/bash -c 'umask 077
    q="$(printf "\047")"   # aspas simples: o dotenv trata o conteúdo entre elas como literal
    # Chave e valor lidos de ENVIRON no awk: -v interpretaria barras invertidas (\n viraria quebra de linha).
    set_kv() { SK="$2" SV="$3" awk "BEGIN{FS=OFS=\"=\"} \$1==ENVIRON[\"SK\"]{print ENVIRON[\"SK\"] \"=\" ENVIRON[\"SV\"]; f=1; next} {print} END{if(!f) print ENVIRON[\"SK\"] \"=\" ENVIRON[\"SV\"]}" "$1" > "$1.tmp" && mv "$1.tmp" "$1"; }
    set_kv "$M_ENV" MAIL_MAILER smtp
    set_kv "$M_ENV" MAIL_HOST smtp.hostinger.com
    set_kv "$M_ENV" MAIL_PORT 465
    set_kv "$M_ENV" MAIL_SCHEME smtps
    set_kv "$M_ENV" MAIL_USERNAME "$M_USER"
    set_kv "$M_ENV" MAIL_FROM_ADDRESS "$M_USER"
    set_kv "$M_ENV" MAIL_FROM_NAME "${q}Fokus Cloud DEV${q}"
    set_kv "$M_ENV" MAIL_PASSWORD "${q}${M_PW}${q}"
    chmod 600 "$M_ENV"'
  unset pw
  artisan "config:cache -q"
  echo "SMTP ligado. Backup do .env: $env_file.bak-$stamp"
  echo "Teste: no site, peça o código de acesso; o e-mail deve chegar em segundos."
}

conta() {
  read -rp "Seu nome completo: " NOME
  read -rp "Seu e-mail: " EMAIL
  read -rsp "Seu CPF (o mesmo do usuário da Vara no DEV): " CPF; echo; CPF="$(printf '%s' "$CPF" | tr -dc 0-9)"
  read -rsp "Senha da conta de teste no Cloud (mín. 12): " S1; echo
  read -rsp "Repita a senha: " S2; echo
  [ "$S1" = "$S2" ] && [ "${#S1}" -ge 12 ] || { echo "ERRO: senhas diferentes ou curtas." >&2; exit 1; }
  [ "${#CPF}" -eq 11 ] || { echo "ERRO: CPF deve ter 11 dígitos." >&2; exit 1; }
  local php_file; php_file="$(as_site 'umask 077 && mktemp')"
  as_site "cat > '$php_file'" <<'PHP'
<?php
require getenv('APP_DIR').'/vendor/autoload.php';
$app = require getenv('APP_DIR').'/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
$cpf = getenv('C_CPF');
if (! App\Support\BrazilianDocuments::cpf($cpf)) { fwrite(STDERR, "ERRO: CPF inválido.\n"); exit(1); }
$user = App\Models\User::where('cpf', $cpf)->first();
$data = ['name' => getenv('C_NOME'), 'email' => strtolower(getenv('C_EMAIL')), 'password' => getenv('C_SENHA'),
    'status' => 'ativa', 'email_verified_at' => now()];
if ($user) { $user->forceFill($data)->save(); echo "Conta atualizada.\n"; }
else { App\Models\User::create($data + ['id' => App\Services\PrefixedUlid::make('USR'), 'cpf' => $cpf]); echo "Conta criada.\n"; }
PHP
  # Os valores passam por variáveis de ambiente, nunca pela linha de comando (visível no ps).
  C_NOME="$NOME" C_EMAIL="$EMAIL" C_CPF="$CPF" C_SENHA="$S1" APP_DIR="$APP" \
    su "$SITE_USER" -s /bin/bash -c "cd '$APP' && $PHP '$php_file'" || true
  shred -u "$php_file" 2>/dev/null || rm -f "$php_file"
  unset S1 S2 CPF
  echo "No primeiro login o Cloud mostra o QR Code do TOTP para o seu aplicativo autenticador."
}

modulo() {
  set_kv() { # arquivo chave valor: substitui ou acrescenta, mantendo modo 600
    local f="$1" k="$2" v="$3"
    if grep -q "^$k=" "$f"; then sed -i "s|^$k=.*|$k=$v|" "$f"; else printf '%s=%s\n' "$k" "$v" >> "$f"; fi
  }
  local stamp; stamp="$(date +%Y%m%d%H%M%S)"
  for f in web.env api.env; do cp -p "$LAW_SHARED/$f" "$LAW_SHARED/$f.bak-$stamp"; done
  set_kv "$LAW_SHARED/web.env" CLOUD_OIDC_ISSUER "$ISSUER"
  set_kv "$LAW_SHARED/web.env" CLOUD_OIDC_CLIENT_ID "$CLIENT_ID"
  set_kv "$LAW_SHARED/web.env" CLOUD_OIDC_REDIRECT_URI "$REDIRECT_URI"
  set_kv "$LAW_SHARED/web.env" LAW_API_INTERNAL_URL http://127.0.0.1:3401
  # O Law é a casca: depois do login a pessoa fica nele (a home antiga da Vara redireciona para cá).
  set_kv "$LAW_SHARED/web.env" LAW_WEB_POST_LOGIN_URL "https://law.ios1vcrime.com.br/"
  set_kv "$LAW_SHARED/api.env" CLOUD_OIDC_ISSUER "$ISSUER"
  set_kv "$LAW_SHARED/api.env" CLOUD_OIDC_AUDIENCE "$CLIENT_ID"
  su - law-fokus -s /bin/bash -c 'cd ~ && pm2 reload fokus-law-api fokus-law-web --update-env >/dev/null && pm2 save >/dev/null && pm2 list'
  echo "Backups: $LAW_SHARED/*.bak-$stamp"
}

projecao() { # segredo da projeção de lotação entre o Cloud e o law-api (REI-567); nenhum valor é exibido
  set_kv() {
    local f="$1" k="$2" v="$3"
    if grep -q "^$k=" "$f"; then sed -i "s|^$k=.*|$k=$v|" "$f"; else printf '%s=%s\n' "$k" "$v" >> "$f"; fi
  }
  local stamp secret; stamp="$(date +%Y%m%d%H%M%S)"
  secret="$(grep -m1 '^LAW_UNIT_PROJECTION_SECRET=' "$LAW_SHARED/api.env" | cut -d= -f2- || true)"
  [ -n "$secret" ] || secret="$(openssl rand -hex 32)"
  cp -p "$LAW_SHARED/api.env" "$LAW_SHARED/api.env.bak-$stamp"
  cp -p "$APP/.env" "$APP/.env.bak-$stamp"
  set_kv "$LAW_SHARED/api.env" LAW_UNIT_PROJECTION_SECRET "$secret"
  # O .env do Cloud pertence à conta do site, por isso a alteração roda com ela.
  # Os valores passam por variáveis de ambiente, nunca pela linha de comando (visível no ps).
  P_SECRET="$secret" P_ISSUER="$ISSUER" P_APP="$APP" \
    su "$SITE_USER" -s /bin/bash -c "$(declare -f set_kv); set_kv \"\$P_APP/.env\" LAW_UNIT_PROJECTION_SECRET \"\$P_SECRET\"; set_kv \"\$P_APP/.env\" LAW_API_URL http://127.0.0.1:3401; set_kv \"\$P_APP/.env\" LAW_OIDC_ISSUER \"\$P_ISSUER\""
  unset secret
  as_site "cd '$APP' && php artisan config:cache >/dev/null"
  su - law-fokus -s /bin/bash -c 'cd ~ && pm2 reload fokus-law-api --update-env >/dev/null && pm2 save >/dev/null && pm2 list'
  echo "Projeção configurada. Backups: $LAW_SHARED/api.env.bak-$stamp e $APP/.env.bak-$stamp"
}

servico() { # segredo de serviço do Law para convidar e cadastrar pessoas no Cloud (REI-728); nenhum valor é exibido
  set_kv() {
    local f="$1" k="$2" v="$3"
    if grep -q "^$k=" "$f"; then sed -i "s|^$k=.*|$k=$v|" "$f"; else printf '%s=%s\n' "$k" "$v" >> "$f"; fi
  }
  local stamp secret; stamp="$(date +%Y%m%d%H%M%S)"
  secret="$(grep -m1 '^LAW_SERVICE_SECRET=' "$LAW_SHARED/api.env" | cut -d= -f2- || true)"
  [ -n "$secret" ] || secret="$(openssl rand -hex 32)"
  cp -p "$LAW_SHARED/api.env" "$LAW_SHARED/api.env.bak-$stamp"
  cp -p "$APP/.env" "$APP/.env.bak-$stamp"
  set_kv "$LAW_SHARED/api.env" LAW_SERVICE_SECRET "$secret"
  set_kv "$LAW_SHARED/api.env" LAW_CLOUD_SERVICE_URL "$ISSUER"
  P_SECRET="$secret" P_APP="$APP" \
    su "$SITE_USER" -s /bin/bash -c "$(declare -f set_kv); set_kv \"\$P_APP/.env\" LAW_SERVICE_SECRET \"\$P_SECRET\""
  unset secret
  as_site "cd '$APP' && php artisan config:cache >/dev/null"
  su - law-fokus -s /bin/bash -c 'cd ~ && pm2 reload fokus-law-api --update-env >/dev/null && pm2 save >/dev/null && pm2 list'
  echo "Segredo de serviço configurado. Backups: $LAW_SHARED/api.env.bak-$stamp e $APP/.env.bak-$stamp"
}

vincular() { # vincula o setor da Vara, ainda sem chave do Law, à unidade 1vcrime-ilheus da organização tjba
  local dbpw unit_id
  dbpw="$(grep -m1 '^DB_PASSWORD=' "$APP/.env" | cut -d= -f2-)"
  unit_id="$(MYSQL_PWD="$dbpw" mysql -h127.0.0.1 -u"$DB_USER" "$DB_NAME" -N -e "SELECT id FROM law_units WHERE name LIKE '%Vara%' AND law_unit_id IS NULL LIMIT 1")"
  unset dbpw
  if [ -z "$unit_id" ]; then echo "Nenhum setor 'Vara' sem vínculo encontrado." >&2; exit 1; fi
  echo "Setor encontrado: $unit_id"
  artisan "fokus:law-units:link '$unit_id' tjba 1vcrime-ilheus"
}

case "$MODE" in
  instalar) instalar ;;
  conta) conta ;;
  email) email ;;
  modulo) modulo ;;
  projecao) projecao ;;
  servico) servico ;;
  vincular) vincular ;;
  *) echo "Uso: bash install-cloud-dev.sh [instalar|conta|email|modulo|projecao|servico|vincular]" >&2; exit 1 ;;
esac
