#!/usr/bin/env bash
# Cria, de forma idempotente, o espaço de trabalho "Expedições" da 1ª Vara Crime de Ilhéus no
# módulo (banco fokus_dev). O catálogo (fluxo e tipo "Tarefa") é carregado depois pela própria API,
# em POST /workspaces/<space_id>/task-catalog/initialize, por quem tem work.catalog.manage.
# Rodar como root no VPS: bash seed-work-space.sh   (pede a senha do root do MySQL)
set -euo pipefail
ORG=tjba
UNIT=1vcrime-ilheus
SPACE_ID=expedicoes-1vcrime-ilheus
CODE=expedicoes
NAME="Expedições"

[ "$(id -u)" -eq 0 ] || { echo "ERRO: rode como root." >&2; exit 1; }
read -rsp "Senha do root do MySQL do servidor: " P; echo
q() { mysql --defaults-extra-file=<(printf '[client]\nuser=root\npassword=%s\n' "$P") --protocol=TCP -h 127.0.0.1 --batch --skip-column-names --default-character-set=utf8mb4 "$@"; }

[ "$(q fokus_dev -e "SELECT COUNT(*) FROM law_units WHERE organization_id = '$ORG' AND unit_id = '$UNIT';")" = 1 ] \
  || { echo "ERRO: unidade $ORG/$UNIT inexistente; rode antes o provision-member.sh." >&2; exit 1; }

q fokus_dev <<SQL
INSERT IGNORE INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
VALUES ('$ORG', '$UNIT', '$SPACE_ID', '$CODE', '$NAME', 'active');
SQL
unset P
echo "Espaço de trabalho pronto: $ORG/$UNIT/$SPACE_ID."
echo "Próximo passo: com um administrador ou líder logado, POST /api/workspaces/$SPACE_ID/task-catalog/initialize."
