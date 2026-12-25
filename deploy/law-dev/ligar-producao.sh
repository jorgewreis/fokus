#!/usr/bin/env bash
# Etapa 7 do plano de produção do Fokus Law, antes da primeira publicação (REI-694).
#
# Rodar como root, a partir de uma cópia do repositório, depois de publicacao-github.sh:
#   bash fokus/deploy/law-dev/ligar-producao.sh
#
# 1. confere se o MySQL aceita os gatilhos que a publicação cria (só lê);
# 2. liga o Fokus Cloud ao Law de produção (login-producao.sh ligar), com cópia do que existia e volta automática;
# 3. faz o Law de produção voltar sozinho quando o servidor reinicia;
# 4. confere para onde o endereço oficial aponta e diz o que mudar no CloudPanel. O vhost é do painel: aqui só se lê.
# Pode ser repetido. Não publica, não reinicia nada e não mostra senhas.
set -euo pipefail

ROOT="${FOKUS_ROOT:-/root}"
SITE_USER=law-fokus-prod
SITE_HOME="${SITE_HOME:-/home/$SITE_USER}"
DOMAIN=law.fokuscloud.com.br
TEST_DOMAIN=law.ios1vcrime.com.br
VHOSTS="${NGINX_VHOSTS:-/etc/nginx/sites-enabled}"
UNITS="${SYSTEMD_UNITS:-/etc/systemd/system}"
HERE="$(cd "$(dirname "$0")" && pwd)"
missing=()

die() { echo; echo "PAROU: $*"; exit 1; }
[ $# -eq 0 ] || { echo "Uso: bash $0" >&2; exit 2; }
[ "$(id -u)" -eq 0 ] || die "rode como root."
id "$SITE_USER" >/dev/null 2>&1 || die "o usuário ${SITE_USER} não existe; falta a etapa 3."

echo "=== 1. MySQL ==="
# Com o registro binário ligado, só contas com privilégio criam gatilhos, a não ser que o servidor permita.
triggers="$(mysql --defaults-file="$ROOT/.fokus-restore-admin.cnf" -BNe \
  'SELECT @@GLOBAL.log_bin = 0 OR @@GLOBAL.log_bin_trust_function_creators = 1' 2>/dev/null || true)"
case "$triggers" in
  1) echo "Aceita os gatilhos do Law." ;;
  0) die "o MySQL não aceita os gatilhos do Law, e a publicação falharia. Nada foi alterado." ;;
  *) die "não consegui entrar no MySQL. Rode antes: bash fokus/deploy/law-dev/copias-producao.sh" ;;
esac

echo; echo "=== 2. Ligação com o Fokus Cloud ==="
status=0
bash "$HERE/login-producao.sh" ligar || status=$?
[ "$status" -ne 3 ] || exit 0
[ "$status" -eq 0 ] || die "a ligação não foi feita. O motivo está acima."

echo; echo "=== 3. Volta automática ==="
unit="pm2-$SITE_USER.service"
if systemctl is-enabled --quiet "$unit" 2>/dev/null; then
  echo "Já estava ligada."
else
  # O programa do PM2 fica na pasta do site: root só lê o caminho dele, e quem o executa é sempre o usuário do site.
  found="$(runuser -u "$SITE_USER" -- env HOME="$SITE_HOME" bash -lc 'command -v pm2; command -v node' </dev/null 2>/dev/null | tail -n 2)"
  pm2="$(sed -n 1p <<<"$found")"; node="$(sed -n 2p <<<"$found")"
  [[ "$pm2" =~ ^/[A-Za-z0-9._/-]+/pm2$ && "$node" =~ ^/[A-Za-z0-9._/-]+/node$ ]] || die "não achei o PM2 do usuário ${SITE_USER}."
  [ ! -e "$UNITS/$unit" ] || die "já existe um serviço ${unit} desligado; não vou trocar o que outra pessoa fez."
  cat >"$UNITS/$unit" <<CONF
[Unit]
Description=PM2 do Fokus Law de produção
After=network-online.target mysql.service mysqld.service
Wants=network-online.target

[Service]
Type=forking
User=$SITE_USER
LimitNOFILE=infinity
Environment=PATH=$(dirname "$node"):$(dirname "$pm2"):/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
Environment=PM2_HOME=$SITE_HOME/.pm2
PIDFile=$SITE_HOME/.pm2/pm2.pid
Restart=on-failure
ExecStart=$pm2 resurrect
ExecReload=$pm2 reload all
ExecStop=$pm2 kill

[Install]
WantedBy=multi-user.target
CONF
  chmod 644 "$UNITS/$unit"
  systemctl daemon-reload
  systemctl enable "$unit" >/dev/null 2>&1 || die "não consegui ligar a volta automática."
  echo "Ligada: vale a partir da próxima vez que o servidor reiniciar."
fi

echo; echo "=== 4. Endereço $DOMAIN ==="
# Sem "grep -q": ele fecha a saída ao achar, e com pipefail isso pareceria "não achei".
serves() { # $1 = domínio. Arquivos do nginx que respondem por ele.
  local file
  for file in "$VHOSTS"/*; do
    [ -f "$file" ] || continue
    if sed 's/#.*//' "$file" | tr '\n' ' ' | grep -oE 'server_name[^;]*;' | tr -s ' ;\t' '\n' | grep -xF "$1" >/dev/null; then echo "$file"; fi
  done
}
mapfile -t files < <(serves "$DOMAIN")
if [ "${#files[@]}" -ne 1 ]; then
  die "esperava um site do CloudPanel com esse endereço e achei ${#files[@]}."
fi
ports() { sed 's/#.*//' "${files[0]}" | grep -oE 'proxy_pass[[:space:]]+https?://(127\.0\.0\.1|localhost):[0-9]+' | grep -oE '[0-9]+$' | sort -u | paste -sd' '; }
now="$(ports || true)"
site="$(basename "${files[0]}" .conf)"
if serves "$TEST_DOMAIN" | grep -xF "${files[0]}" >/dev/null; then
  echo "Este site também atende $TEST_DOMAIN, o Law de testes."
  missing+=("separar os dois endereços no CloudPanel. NÃO mude as portas: isso derrubaria o Law de testes")
elif [ "$now" = "3410 3411" ]; then
  echo "Já aponta para o Law de produção."
else
  echo "Site no CloudPanel: $site"
  echo "Portas de hoje: ${now:-nenhuma}"
  missing+=("no CloudPanel, site $site, apontar para as portas 3410 (site) e 3411 (/api/)")
fi

echo
if [ "${#missing[@]}" -eq 0 ]; then
  echo "SERVIDOR PRONTO PARA A PUBLICAÇÃO."
else
  echo "QUASE PRONTO. Falta:"; printf -- '- %s.\n' "${missing[@]}"
fi
