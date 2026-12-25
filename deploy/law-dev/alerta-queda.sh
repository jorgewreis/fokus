#!/usr/bin/env bash
# Um monitor só (Better Stack) para a produção: o Law no ar e as cópias em dia (REI-694, etapa 8).
#
# Instalado como /usr/local/sbin/fokus-law-prod-saude por conferir-producao.sh e chamado a cada 5 minutos. O toque só sai quando a
# API, o banco e o site respondem e a última conferência das cópias (fokus-copias-alerta, às 04:00) foi boa. O toque encerra
# qualquer alerta aberto no monitor; por isso ninguém mais pode dá-lo. Na segunda falha seguida, informa a falha com o motivo.
# A consulta é interna ao servidor: nada é exposto na internet. O endereço do monitor nunca vai à tela nem à lista de processos.
set -euo pipefail
CONF="${ALERT_CONF:-/root/.fokus-alerta-copias.env}"
STATE="${ALERT_STATE:-/var/lib/fokus-copias}"
[ -r "$CONF" ] || { echo "O endereço do monitor não está configurado." >&2; exit 1; }
# shellcheck disable=SC1090
source "$CONF"
[[ "${ALERT_URL:-}" =~ ^https://[^[:space:]\"\\]+$ ]] || { echo "O endereço do monitor é inválido." >&2; exit 1; }

send() { # $1 = final do endereço, $2 = motivo
  { printf 'url = "%s%s"\n' "$ALERT_URL" "$1"; [ -z "$2" ] || printf 'data = "%s"\n' "$2"; } | curl -fsS -m 20 --retry 2 -o /dev/null --config - 2>/dev/null
}
reason=""
for address in 3411/health/ready 3410/signed-out; do
  curl -fsS -m 15 -o /dev/null "http://127.0.0.1:$address" 2>/dev/null || reason="O Fokus Law de producao nao responde."
done
if [ -z "$reason" ]; then
  read -r result checked 2>/dev/null <"$STATE/estado" || { result=""; checked=0; }
  if [ "$result" != bom ]; then reason="Alguma copia de seguranca do servidor nao esta em dia."
  # A conferência é diária: sem uma nova em 26 horas, ela própria parou.
  elif [ $(($(date +%s) - checked)) -gt 93600 ]; then reason="A conferencia diaria das copias nao rodou."; fi
fi

if [ -z "$reason" ]; then
  rm -f "$STATE/falhas"
  send "" "" || { echo "Está tudo certo, mas não consegui avisar o monitor." >&2; exit 1; }
  exit 0
fi
# Uma falha só pode ser uma publicação em andamento.
failures=$(($(cat "$STATE/falhas" 2>/dev/null || echo 0) + 1)); echo "$failures" >"$STATE/falhas"
if [ "$failures" -eq 2 ]; then send /fail "$reason" || rm -f "$STATE/falhas"; fi
echo "$reason" >&2
exit 1
