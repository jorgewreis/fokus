#!/usr/bin/env bash
# Etapa 5 do plano de produção do Fokus Law: cópia diária, envio cifrado para fora, rotação dos registros e alerta (REI-694).
#
# Rodar como root, a partir de uma cópia do repositório, depois de site-producao.sh:
#   bash fokus/deploy/law-dev/copias-producao.sh
#
# Pode ser repetido. Aproveita o que o Law de testes já tem no servidor: o destino no Google Drive e a chave pública de cifra,
# com pasta própria para a produção e para o Fokus Lead, e o endereço do monitor, que passa a responder por todas as cópias.
# Não mostra senhas nem endereços. Só pede a senha do MySQL se a que está guardada não valer mais.
set -euo pipefail

ROOT="${FOKUS_ROOT:-/root}"
SITE_USER=law-fokus-prod
DB_NAME=fokus_prod
HERE="$(cd "$(dirname "$0")" && pwd)"
DEV_CONF="$ROOT/.fokus-offsite.env"
ADMIN_CNF="$ROOT/.fokus-restore-admin.cnf"
ALERT_CONF="$ROOT/.fokus-alerta-copias.env"
SAVED="$ROOT/.fokus-etapa5-$(date +%Y%m%d-%H%M%S)"
problems=()

die() { echo "PAROU: $*" >&2; trap - ERR; exit 1; }
trap 'echo "PAROU: erro inesperado na linha $LINENO. Pode rodar de novo." >&2' ERR
problem() { problems+=("$1"); echo "PROBLEMA: $1"; }
private() { install -m 600 /dev/null "$1"; }

[ $# -eq 0 ] || { echo "Uso: bash $0" >&2; exit 2; }
[ "$(id -u)" -eq 0 ] || die "rode como root."
for tool in mysql mysqldump systemctl age rclone curl logrotate python3; do
  command -v "$tool" >/dev/null 2>&1 || die "${tool} não encontrado."
done
id "$SITE_USER" >/dev/null 2>&1 || die "o usuário ${SITE_USER} não existe; falta a etapa 3."
[ -r "$DEV_CONF" ] || die "não achei a configuração do envio do Law de testes."

echo "=== 1. Acesso ao MySQL ==="
admin_works() { mysql --defaults-file="$1" -BNe "SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name='$DB_NAME'" 2>/dev/null; }
exists=""
[ ! -s "$ADMIN_CNF" ] || exists="$(admin_works "$ADMIN_CNF" || true)"
if [ -z "$exists" ]; then
  echo "A senha guardada do MySQL não vale mais. Digite a atual (nada aparece na tela)."
  read -rsp "Senha do root do MySQL: " password; echo
  [ -n "$password" ] || die "senha vazia."
  password="${password//\\/\\\\}"; password="${password//\"/\\\"}"
  fresh="$(mktemp "$ROOT/.fokus-admin.XXXXXX")"
  # loose-: opção ignorada por clientes que não a têm. O MySQL 8.4 a exige na primeira entrada sem TLS.
  printf '[client]\nuser=root\npassword="%s"\nhost=127.0.0.1\nport=3306\nprotocol=TCP\nloose-get-server-public-key\n' "$password" >"$fresh"
  password=""
  exists="$(admin_works "$fresh" || true)"
  [ -n "$exists" ] || { rm -f "$fresh"; die "o MySQL não aceitou a senha. Nada foi alterado; rode de novo."; }
  mv "$fresh" "$ADMIN_CNF"
fi
[ "$exists" = 1 ] || die "o banco ${DB_NAME} não existe; falta a etapa 3."
echo "Tudo certo."

echo; echo "=== 2. Cópia diária do Law de produção ==="
steps="$(LAW_ENV=prod DEPLOY_USER="$SITE_USER" bash "$HERE/ops/install-ops.sh" 2>&1 </dev/null)" || { tail -n 3 <<<"$steps"; die "a instalação da cópia falhou."; }
/usr/local/sbin/fokus-law-provision-backup-prod >/dev/null || die "não consegui criar a conta da cópia."

# Destino de cada cópia: ao lado da pasta do Law de testes, nunca dentro dela, cuja limpeza apaga o que passou do prazo.
destination() { # $1 = nome da pasta, $2 = dias guardados fora (padrão: os do Law de testes)
  local name="$1" days="${2:-}"
  ( set +u; unset OFFSITE_REMOTE AGE_RECIPIENT OFFSITE_RETENTION_DAYS
    # shellcheck disable=SC1090
    source "$DEV_CONF"
    remote="${OFFSITE_REMOTE%/}"; path="${remote#*:}"
    [ -n "$AGE_RECIPIENT" ] && [ -n "$path" ] && [ "$path" != "$remote" ] || exit 1
    case "$path" in
      dev) remote="${remote%dev}$name" ;;
      */dev) remote="${remote%/dev}/$name" ;;
      *) remote="${remote}-$name" ;;
    esac
    printf 'OFFSITE_REMOTE=%q\nAGE_RECIPIENT=%q\nOFFSITE_RETENTION_DAYS=%q\n' "$remote" "$AGE_RECIPIENT" "${days:-${OFFSITE_RETENTION_DAYS:-90}}" )
}
configure() { # $1 = nome da pasta, $2 = dias
  local target="$ROOT/.fokus-offsite-$1.env" content
  [ ! -s "$target" ] || return 0
  content="$(destination "$1" "${2:-}")" || die "não reconheci o destino do envio do Law de testes."
  private "$target"; printf '%s\n' "$content" >"$target"
}
run_unit() { # $1 = unidade. Mostra só as linhas que os roteiros escrevem.
  local since; since="$(date '+%Y-%m-%d %H:%M:%S')"
  if systemctl start "$1.service"; then echo "Cópia feita e enviada para fora do servidor, cifrada."; return 0; fi
  journalctl -u "$1.service" --since "$since" -o cat --no-pager | grep -E '^ERRO|Failed to' | tail -n 3 | cut -c1-200 || true
  return 1
}
configure prod
run_unit fokus-law-backup-prod || problem "a cópia do Law de produção ou o envio dela falhou"

echo; echo "=== 3. Envio da cópia do Fokus Lead ==="
if [ -f /etc/systemd/system/fokus-lead-backup.service ]; then
  configure lead 7  # decisão do Jorge em 25/12/2026: 7 dias guardados
  cat >/usr/local/sbin/fokus-lead-offsite-backup <<WRAP
#!/usr/bin/env bash
set -euo pipefail
export DB_NAME=fokuslead BACKUP_DIR=/var/backups/fokus-lead OFFSITE_CONF=$ROOT/.fokus-offsite-lead.env
exec bash /usr/local/lib/fokus-law/offsite-backup.sh
WRAP
  chmod 755 /usr/local/sbin/fokus-lead-offsite-backup
  install -d -m 755 /etc/systemd/system/fokus-lead-backup.service.d
  printf '[Service]\nExecStart=/usr/local/sbin/fokus-lead-offsite-backup\n' >/etc/systemd/system/fokus-lead-backup.service.d/envio.conf
  systemctl daemon-reload
  run_unit fokus-lead-backup || problem "a cópia do Fokus Lead ou o envio dela falhou"
else
  problem "a cópia do Fokus Lead não está instalada"
fi

echo; echo "=== 4. Registros ==="
# Decisão de 16/12/2026: registros só no servidor, rotação diária, 14 dias, comprimidos.
api=/etc/logrotate.d/law-fokus-prod-api
logs="/home/$SITE_USER/.pm2/logs"
rotate_as() { # $1 = usuário, $2 = grupo com que o logrotate trabalha
  cat >"$api" <<CONF
$logs/*.log {
    su $1 $2
    daily
    rotate 14
    missingok
    notifempty
    compress
    delaycompress
    copytruncate
}
CONF
  chmod 644 "$api"
}
# Simula como o sistema roda todo dia: com as linhas gerais de /etc/logrotate.conf. Sem elas (o "su" do Ubuntu), as pastas de
# registros do CloudPanel são recusadas, e a conferência acusaria um erro que não existe.
rotation_errors() { # $1 = arquivo. Escreve os erros; sem saída, está certo.
  local general simulated status=0
  general="$(mktemp)"
  { grep -vE '^\s*include\s' /etc/logrotate.conf || true; echo "include $1"; } >"$general"
  simulated="$(logrotate -d "$general" 2>&1)" || status=$?
  rm -f "$general"
  grep -iE '^error' <<<"$simulated" | cut -c1-300 || true
  if [ "$status" -ne 0 ] && ! grep -qiE '^error' <<<"$simulated"; then echo "error: logrotate terminou com o código $status"; fi
}
# De preferência com o usuário do site. Se ele não alcança a pasta, como root, do jeito que o Law de testes já faz.
rotate_as "$SITE_USER" "$(id -gn "$SITE_USER")"
[ -z "$(rotation_errors "$api")" ] || rotate_as root root
nginx=/etc/logrotate.d/$SITE_USER
if [ -f "$nginx" ] && grep -qE '^\s*rotate [0-9]+' "$nginx" && ! grep -qE '^\s*rotate 14\s*$' "$nginx"; then
  install -d -m 700 "$SAVED"; cp -p "$nginx" "$SAVED/"
  sed -i -E 's/^(\s*)rotate [0-9]+/\1rotate 14/' "$nginx"
fi
checked=1
for file in "$api" "$nginx"; do
  [ -f "$file" ] || continue
  errors="$(rotation_errors "$file")"
  [ -z "$errors" ] || { checked=0; head -n 2 <<<"$errors"; }
done
if [ "$checked" -eq 1 ]; then echo "Guardados por 14 dias, comprimidos, só no servidor."; else problem "a rotação dos registros tem erro"; fi
# O PM2 roda com o usuário do site: sem acesso à própria pasta, a publicação do Law não sobe.
if [ -d "$logs" ] && ! runuser -u "$SITE_USER" -- test -w "$logs"; then
  problem "o usuário do site não alcança a própria pasta de registros, e isso impediria a publicação"
  namei -om "$logs" | tail -n +2
fi

echo; echo "=== 5. Alerta por e-mail ==="
install -d -m 755 /usr/local/lib/fokus-copias
install -m 755 "$HERE/conferir-copias.sh" /usr/local/lib/fokus-copias/conferir-copias.sh
install -m 755 "$HERE/alerta-copias.sh" /usr/local/sbin/fokus-copias-alerta
install -m 644 "$HERE/systemd/fokus-copias-alerta.service" "$HERE/systemd/fokus-copias-alerta.timer" /etc/systemd/system/
systemctl daemon-reload
if [ ! -s "$ALERT_CONF" ]; then
  url="$( set +u; unset BACKUP_HEARTBEAT_URL
    # shellcheck disable=SC1090
    source "$DEV_CONF"; printf '%s' "$BACKUP_HEARTBEAT_URL" )"
  if [ -n "$url" ]; then private "$ALERT_CONF"; printf 'ALERT_URL=%q\n' "$url" >"$ALERT_CONF"; fi
fi
if [ ! -s "$ALERT_CONF" ]; then
  problem "o Law de testes não tem endereço de monitor, então o alerta não foi ligado"
elif /usr/local/sbin/fokus-copias-alerta; then
  systemctl enable --now fokus-copias-alerta.timer >/dev/null 2>&1
  # O toque agora só vale com todas as cópias em dia: o do Law de testes sozinho esconderia a falha das outras.
  if grep -qE '^\s*(export\s+)?BACKUP_HEARTBEAT_URL=' "$DEV_CONF"; then
    install -d -m 700 "$SAVED"; cp -p "$DEV_CONF" "$SAVED/"
    sed -i -E 's/^(\s*(export\s+)?BACKUP_HEARTBEAT_URL=)/# Passou para o alerta geral das cópias: \1/' "$DEV_CONF"
  fi
  echo "Alerta ligado: confere todas as cópias todo dia, às 04:00."
else
  problem "nem todas as cópias estão em dia, então o alerta geral ainda não foi ligado"
fi

echo
if [ "${#problems[@]}" -eq 0 ]; then
  echo "ETAPA 5 PRONTA. Falta só o teste do e-mail: fokus-copias-alerta testar"
else
  echo "FALTOU ALGO:"; printf -- '- %s.\n' "${problems[@]}"
  exit 1
fi
