#!/usr/bin/env bash
# Dá o toque no monitor (Better Stack) enquanto a API, o banco e o site do Law de produção respondem (REI-694, etapa 8).
#
# Instalado como /usr/local/sbin/fokus-law-prod-saude por conferir-producao.sh e chamado a cada 5 minutos. Sem resposta não há
# toque, e o monitor manda o e-mail. A consulta é interna ao servidor: nada é exposto na internet.
set -euo pipefail
CONF="${HEALTH_CONF:-/root/.fokus-alerta-law-prod.env}"
[ -r "$CONF" ] || { echo "O endereço do monitor não está configurado." >&2; exit 1; }
# shellcheck disable=SC1090
source "$CONF"
[[ "${ALERT_URL:-}" =~ ^https://[^[:space:]\"\\]+$ ]] || { echo "O endereço do monitor é inválido." >&2; exit 1; }
for address in 3411/health/ready 3410/signed-out; do
  curl -fsS -m 15 -o /dev/null "http://127.0.0.1:$address" || { echo "O Law de produção não respondeu." >&2; exit 1; }
done
# O endereço é tratado como segredo: vai pela entrada padrão, fora da lista de processos.
printf 'url = "%s"\n' "$ALERT_URL" | curl -fsS -m 20 --retry 2 -o /dev/null --config - 2>/dev/null \
  || { echo "O Law responde, mas não consegui avisar o monitor." >&2; exit 1; }
