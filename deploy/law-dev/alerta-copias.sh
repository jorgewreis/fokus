#!/usr/bin/env bash
# Avisa por e-mail quando alguma cópia de segurança do servidor não está em dia (REI-694, etapa 5).
#
# Instalado como /usr/local/sbin/fokus-copias-alerta por copias-producao.sh. Roda todo dia às 04:00 de Salvador, depois de todas
# as cópias. Confere as do CloudPanel, do Law (testes e produção) e do Fokus Lead, inclusive o envio para fora. Só com tudo em dia
# dá o toque no monitor (Better Stack); sem o toque, ou com a falha informada, o monitor manda o e-mail.
#
# Uso, como root:
#   fokus-copias-alerta           confere e avisa o monitor
#   fokus-copias-alerta testar    simula uma falha, para conferir se o e-mail chega, e normaliza dois minutos depois
#
# O endereço do monitor fica em /root/.fokus-alerta-copias.env (modo 600) e nunca aparece na tela nem na lista de processos.
set -euo pipefail

CONF="${ALERT_CONF:-/root/.fokus-alerta-copias.env}"
CHECK="${ALERT_CHECK:-/usr/local/lib/fokus-copias/conferir-copias.sh}"
PAUSE="${ALERT_PAUSE:-120}"
# Resultado da última conferência, lido por fokus-law-prod-saude. Com o arquivo "unico", é ele quem dá o toque, a cada 5 minutos.
STATE="${ALERT_STATE:-/var/lib/fokus-copias}"
HEALTH="${ALERT_HEALTH:-/usr/local/sbin/fokus-law-prod-saude}"
die() { echo "ERRO: $*" >&2; exit 1; }
[ "$(id -u)" -eq 0 ] || die "rode como root."
case "${1:-}" in ''|testar) ;; *) echo "Uso: $0 [testar]" >&2; exit 2 ;; esac
[ -r "$CONF" ] || die "o endereço do monitor não está configurado."
# shellcheck disable=SC1090
source "$CONF"
[[ "${ALERT_URL:-}" =~ ^https://[^[:space:]\"\\]+$ ]] || die "o endereço do monitor é inválido."

touch_monitor() { printf 'url = "%s%s"\n' "$ALERT_URL" "$1" | curl -fsS -m 20 --retry 3 -o /dev/null --config - 2>/dev/null; }
# Só o Better Stack aceita que a falha seja informada. Nos demais, basta a falta do toque.
report_failure() { [[ "$ALERT_URL" =~ ^https://[a-z.]*(betterstack|betteruptime)\.com/[^?]*$ ]] && touch_monitor /fail; }

if [ "${1:-}" = testar ]; then
  report_failure || die "não consegui informar a falha de teste ao monitor."
  echo "Falha de TESTE informada. O e-mail deve chegar em instantes. Aguarde: em 2 minutos eu normalizo."
  sleep "$PAUSE"
  if [ -e "$STATE/unico" ]; then
    # Quem normaliza é a conferência de verdade: se o Law estiver fora, o teste não pode encerrar o alerta real. Contar uma falha
    # antes faz um problema que continua ser informado de novo, já nesta conferência.
    echo 1 >"$STATE/falhas"
    "$HEALTH" || die "o teste acabou, mas há um problema de verdade, informado ao monitor."
    echo "Teste encerrado: monitor normalizado."
    exit 0
  fi
  touch_monitor '' || die "não consegui normalizar o monitor. Rode de novo, sem 'testar'."
  echo "Teste encerrado: monitor normalizado."
  exit 0
fi

remember() { install -d -m 700 "$STATE"; printf '%s %s\n' "$1" "$(date +%s)" >"$STATE/estado"; }
# Todas as cópias terminam antes deste horário: uma da véspera já é atraso.
report="$(LATE_HOURS="${LATE_HOURS:-20}" bash "$CHECK")" || report="RESULTADO: PAROU. A conferência falhou."
sed -n '/^RESULTADO/,$p' <<<"$report"
if grep -qx 'RESULTADO: todas as cópias em dia e inteiras\.' <<<"$report"; then
  remember bom
  if [ -e "$STATE/unico" ]; then echo "Tudo em dia. O monitor é avisado a cada 5 minutos, junto com o Law."; exit 0; fi
  touch_monitor '' || die "as cópias estão em dia, mas não consegui avisar o monitor."
  echo "Monitor avisado: tudo em dia."
else
  remember ruim
  report_failure && echo "Monitor avisado da falha: um e-mail será enviado." || echo "O monitor vai alertar pela falta do toque."
  exit 1
fi
