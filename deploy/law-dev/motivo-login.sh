#!/usr/bin/env bash
# Mostra por que o Law de produção recusou as últimas entradas (REI-694). Só lê os registros da API e a situação das contas.
#
# Rodar como root:  bash fokus/deploy/law-dev/motivo-login.sh
# Das entradas sai só hora, rota e código da resposta. Das contas, os perfis, o acesso e os dois últimos números do CPF
# vinculado, para a pessoa reconhecer a própria conta: nenhum nome, CPF inteiro, endereço ou conteúdo.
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
'

echo "=== Contas no Law ==="
mysql --defaults-file="${FOKUS_ROOT:-/root}/.fokus-restore-admin.cnf" --default-character-set=utf8mb4 -BNr fokus_prod 2>/dev/null <<'SQL' || echo "Não consegui ler as contas."
SET SESSION TRANSACTION READ ONLY;
START TRANSACTION;
SELECT CONCAT('Conta ', ROW_NUMBER() OVER (ORDER BY a.created_at, a.subject), ', criada em ', DATE_FORMAT(CONVERT_TZ(a.created_at, @@session.time_zone, '-03:00'), '%d/%m %H:%i'), '\n',
  '  acesso: ', IF(a.status = 'active' AND COALESCE(r.status, '') = 'active', 'ativo', 'cortado'),
  IF(a.access_ends_at_ms IS NOT NULL AND a.access_ends_at_ms <= UNIX_TIMESTAMP() * 1000, ', vencido', ''), '\n',
  '  perfil principal: ', COALESCE(CONVERT(r.role_code USING utf8mb4) COLLATE utf8mb4_0900_ai_ci, 'nenhum'), '\n',
  '  perfis marcados: ', COALESCE((SELECT GROUP_CONCAT(CONVERT(p.profile_key USING utf8mb4) COLLATE utf8mb4_0900_ai_ci ORDER BY p.profile_key SEPARATOR ', ') FROM law_user_unit_role_profiles AS p
    WHERE p.issuer = a.issuer AND p.subject = a.subject AND p.organization_id = a.organization_id AND p.unit_id = a.unit_id), 'nenhum'), '\n',
  '  CPF vinculado: ', IF(i.subject IS NULL, 'não', CONCAT('final ', CONVERT(RIGHT(i.cpf_last_four, 2) USING utf8mb4) COLLATE utf8mb4_0900_ai_ci, ', em ',
    DATE_FORMAT(CONVERT_TZ(i.linked_at, @@session.time_zone, '-03:00'), '%d/%m %H:%i'),
    IF(i.linked_by_issuer = a.issuer AND i.linked_by_subject = a.subject, ', pela própria conta', ', por outra conta'))))
FROM law_user_unit_assignments AS a
LEFT JOIN law_user_unit_roles AS r ON r.issuer = a.issuer AND r.subject = a.subject AND r.organization_id = a.organization_id AND r.unit_id = a.unit_id
LEFT JOIN law_user_identity_links AS i ON i.issuer = a.issuer AND i.subject = a.subject
ORDER BY a.created_at, a.subject;
ROLLBACK;
SQL
echo "FIM."
