#!/usr/bin/env bash
# Etapa 8 do plano de produção do Fokus Law, parte do servidor (REI-694): prova que a cópia restaura e liga o alerta de queda.
#
# Rodar como root, a partir de uma cópia do repositório, depois da primeira publicação:
#   bash fokus/deploy/law-dev/conferir-producao.sh
#
# 1. faz uma cópia do banco de produção e a restaura num banco de ensaio, que é apagado no fim. O banco real só é lido;
# 2. passa o monitor de queda, hoje no Law de testes, para o de produção, depois de um "sim";
# 3. confere os registros (sem mostrar nenhuma linha) e o vhost, e diz o que falta. O vhost é do CloudPanel: aqui só se lê.
# Pode ser repetido. Não publica e não mostra senhas nem o endereço do monitor.
set -euo pipefail

ROOT="${FOKUS_ROOT:-/root}"
SBIN="${FOKUS_SBIN:-/usr/local/sbin}"
UNITS="${SYSTEMD_UNITS:-/etc/systemd/system}"
CRON="${CRON_ROOT:-}"
NGINX="${NGINX_CONF_D:-/etc/nginx/conf.d}"
SITE_USER=law-fokus-prod
SITE_HOME="${SITE_HOME:-/home/$SITE_USER}"
VHOST="${NGINX_VHOST:-/etc/nginx/sites-enabled/law.fokuscloud.com.br.conf}"
CONF="$ROOT/.fokus-alerta-law-prod.env"
HERE="$(cd "$(dirname "$0")" && pwd)"
missing=(); lines=()
notes="$(mktemp)"; trap 'rm -f "$notes"' EXIT

die() { echo "PAROU: $*"; exit 1; }
[ $# -eq 0 ] || { echo "Uso: bash $0" >&2; exit 2; }
[ "$(id -u)" -eq 0 ] || die "rode como root."
curl -fsS -m 15 -o /dev/null http://127.0.0.1:3411/health/ready || die "o Law de produção não está respondendo."

echo "=== 1. Ensaio de restauração ==="
# A cópia tem de ser posterior à publicação, senão a comparação com o banco real falharia sem haver defeito.
"$SBIN/fokus-law-backup-prod" >/dev/null || die "a cópia do banco falhou."
if rehearsal="$("$SBIN/fokus-law-restore-rehearsal-prod" 2>&1)" \
  && grep -qF 'Restauração conferida: contagens iguais.' <<<"$rehearsal" && grep -qE '^Banco de ensaio .* apagado\.$' <<<"$rehearsal"; then
  echo "A cópia restaurou inteira: $(sed -nE 's/^Restaurado \(tabelas, gatilhos\): ([0-9]+)[[:space:]]+([0-9]+)$/\1 tabelas e \2 gatilhos/p' <<<"$rehearsal")."
  echo "O banco de ensaio foi apagado."
else
  grep -E '^ERRO' <<<"$rehearsal" | cut -c1-200 || true
  missing+=("entender por que o ensaio de restauração falhou")
fi

echo; echo "=== 2. Alerta de queda ==="
turn_on() {
  install -m 755 "$HERE/alerta-queda.sh" "$SBIN/fokus-law-prod-saude"
  install -m 644 "$HERE/systemd/fokus-law-prod-saude.service" "$HERE/systemd/fokus-law-prod-saude.timer" "$UNITS/"
  systemctl daemon-reload
  "$SBIN/fokus-law-prod-saude" || return 1
  systemctl enable --now fokus-law-prod-saude.timer >/dev/null 2>&1
}
if [ -s "$CONF" ]; then
  if turn_on; then echo "Já estava ligado: confere a produção a cada 5 minutos."; else missing+=("entender por que o alerta de queda não respondeu"); fi
else
  schedule=""; line=""; url=""
  if match="$(python3 -I "$HERE/achar-monitor.py" "$CRON" "$ROOT/.fokus-alerta-copias.env" 2>"$notes")"; then
    IFS=$'\t' read -r _ schedule line url <<<"$match"
  fi
  if [ -z "$url" ]; then
    echo "Não achei, sozinho, o agendamento do monitor do Law de testes."
    cat "$notes"
    missing+=("localizar o monitor de queda. Me mande esta tela")
  else
    echo "O monitor de queda vigia hoje o Law de testes. Ele passará a"
    echo "vigiar o de produção; o de testes fica sem alerta de queda."
    host="${url#*://}"; echo "Serviço do monitor: ${host%%[/?]*}"
    answer=""; read -rp "Digite sim para mudar: " answer || true
    if [ "${answer,,}" != sim ]; then
      echo "Nada mudou no alerta."; missing+=("ligar o alerta de queda da produção")
    else
      ( umask 077; printf 'ALERT_URL=%q\n' "$url" >"$CONF" )
      if turn_on; then
        # Só depois de a produção responder pelo monitor: assim ele nunca fica sem ninguém. A cópia fica em /root.
        saved="$ROOT/.fokus-etapa8-$(date +%Y%m%d-%H%M%S)"; install -d -m 700 "$saved"; cp -p "$schedule" "$saved/"
        # Linha 0: o agendamento ocupa o arquivo inteiro.
        if [ "$line" -eq 0 ]; then target='/^[^#]/'; else target="$line"; fi
        sed -i "${target}s/^/# Passou para o Law de produção: /" "$schedule"
        echo "Ligado: confere a produção a cada 5 minutos."
      else
        rm -f "$CONF"; missing+=("entender por que o alerta de queda não respondeu. O do Law de testes continua como estava")
      fi
    fi
  fi
fi

echo; echo "=== 3. Registros e site ==="
# Procura o que nunca pode estar nos registros. Só conta; nenhuma linha vai à tela.
leaks="$( { cat "$SITE_HOME"/.pm2/logs/fokus-law-*.log 2>/dev/null || true; } | grep -cE \
  '[0-9]{3}\.[0-9]{3}\.[0-9]{3}-[0-9]{2}|[0-9]{7}-[0-9]{2}\.[0-9]{4}\.[0-9]\.[0-9]{2}\.[0-9]{4}|"(cookie|set-cookie|authorization|x-csrf-token)":"[^["]' || true)"
if [ "${leaks:-0}" -eq 0 ]; then echo "Registros do sistema: sem CPF, processo ou sessão."; else missing+=("examinar $leaks linhas dos registros com dado que não deveria estar lá"); fi
# O formato do registro sem endereços completos é uma definição geral do nginx, sem efeito até o vhost usá-la.
defined() { nginx -T 2>/dev/null | grep -E '^[[:space:]]*log_format[[:space:]]+law_private' >/dev/null; }
format=1
if ! defined; then
  target="$NGINX/fokus-law-log-privado.conf"
  if [ -d "$NGINX" ] && [ ! -e "$target" ] && install -m 644 "$HERE/nginx-log-privado.conf" "$target"; then
    if ! nginx -t >/dev/null 2>&1 || ! defined; then rm -f "$target"; format=0; fi
  else
    format=0
  fi
fi
if [ ! -r "$VHOST" ]; then
  missing+=("conferir o vhost, que não está onde eu esperava")
else
  vhost="$(sed 's/#.*//' "$VHOST")"
  if grep -i 'add_header[[:space:]]*Strict-Transport-Security' <<<"$vhost" >/dev/null; then echo "Conexão segura obrigatória: ligada."
  else lines+=('add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;'); fi
  # Vale para o site inteiro: um registro comum que sobre, em qualquer bloco, ainda guardaria endereços completos.
  logs="$(grep -oE 'access_log[[:space:]][^;]*;' <<<"$vhost" || true)"
  if [ -n "$logs" ] && ! grep -vE 'law_private;|access_log[[:space:]]+off;' <<<"$logs" >/dev/null; then echo "Registro de acessos: sem endereços completos."
  elif [ "$format" -eq 0 ]; then missing+=("preparar o registro de acessos sem endereços completos: o nginx não aceitou a definição")
  else
    log="$(grep -oE 'access_log[[:space:]]+/[^[:space:];]+' <<<"$vhost" | awk 'NR == 1 { print $2 }' || true)"
    lines+=("access_log ${log:-/var/log/nginx/law-prod.log} law_private;" "error_log /dev/null;")
  fi
  if [ "${#lines[@]}" -gt 0 ]; then
    missing+=("no CloudPanel, Vhost de law.fokuscloud.com.br, trocar {{nginx_access_log}} e {{nginx_error_log}} pelas linhas abaixo")
  fi
fi

echo
if [ "${#missing[@]}" -eq 0 ]; then echo "SERVIDOR CONFERIDO."
else echo "CONFERIDO, com pendências:"; printf -- '- %s.\n' "${missing[@]}"
  if [ "${#lines[@]}" -gt 0 ]; then echo; printf '%s\n' "${lines[@]}"; fi
fi
