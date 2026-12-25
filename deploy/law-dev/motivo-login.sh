#!/usr/bin/env bash
# Mostra por que o Law de produção recusou as últimas entradas (REI-694). Só lê os registros da API.
#
# Rodar como root:  bash fokus/deploy/law-dev/motivo-login.sh
# Sai só hora, rota e código da resposta: nenhum nome, CPF, endereço ou conteúdo.
set -euo pipefail

SITE_HOME="${SITE_HOME:-/home/law-fokus-prod}"
[ $# -eq 0 ] || { echo "Uso: bash $0" >&2; exit 2; }
shopt -s nullglob
files=("$SITE_HOME"/.pm2/logs/fokus-law-api-prod-*.log)
[ ${#files[@]} -gt 0 ] || { echo "PAROU: não achei os registros da API em $SITE_HOME/.pm2/logs."; exit 1; }

# Filtra antes de cortar: muitas respostas de saúde depois de uma entrada não a tiram do resultado.
{ grep -h -F '"/auth/' "${files[@]}" || true; } | tail -n 400 | python3 -c '
import json, sys, datetime
MEANING = {
    204: "entrada aceita",
    401: "o Law não aceitou a identidade enviada pelo Cloud (token)",
    403: "a pessoa não tem acesso ativo a esta unidade no Law",
    429: "tentativas demais em pouco tempo ou, na entrada de suporte, chamado que já esgotou os acessos",
    503: "o Law não conseguiu consultar o banco ou o Cloud",
}
rows = []
for line in sys.stdin:
    try:
        entry = json.loads(line)
    except ValueError:
        continue
    if not isinstance(entry, dict) or entry.get("route") not in ("/auth/exchange", "/auth/support-exchange"):
        continue
    status = entry.get("statusCode")
    when = entry.get("time")
    if not isinstance(status, int) or not isinstance(when, (int, float)):
        continue
    rows.append((when, entry["route"], status))
rows.sort()
print("=== Últimas entradas no Law de produção (hora de Brasília) ===")
if not rows:
    print("Nenhuma tentativa aparece nos registros atuais da API. Se a entrada foi tentada há pouco, a recusa foi antes dela, no site.")
for when, route, status in rows[-6:]:
    stamp = datetime.datetime.fromtimestamp(when / 1000, datetime.timezone(datetime.timedelta(hours=-3))).strftime("%d/%m %H:%M:%S")
    kind = "suporte" if route.endswith("support-exchange") else "normal"
    print(f"{stamp}  {kind}  {status}  {MEANING.get(status, "resposta não prevista")}")
print("FIM.")
'
