#!/usr/bin/env bash
# Dá a uma conta do Fokus Cloud DEV acesso à unidade da Vara no módulo (banco fokus_dev).
# Rodar como root no VPS: bash provision-member.sh   (pede a senha do root do MySQL e o e-mail)
# Assinatura (REI-927): LAW_ENV=prod CLOUD_ISSUER=https://www.fokuscloud.com.br CLOUD_DB=<banco do Cloud de produção> \
#   bash provision-member.sh   (a unidade padrão é a 1ª Vara; outra usa ORG, ORG_NAME, UNIT e UNIT_NAME)
# O vínculo por CPF é gravado pelo próprio módulo no primeiro login (claim assinado do Cloud).
set -euo pipefail
LAW_ENV="${LAW_ENV:-}"
[[ -z "$LAW_ENV" || ( "$LAW_ENV" =~ ^[a-z][a-z0-9]{1,11}$ && "$LAW_ENV" != dev ) ]] \
  || { echo "ERRO: LAW_ENV deve ter de 2 a 12 letras minúsculas ou números, começar por letra e não ser 'dev' (o DEV é sem LAW_ENV)." >&2; exit 1; }
DB="fokus_${LAW_ENV:-dev}"
if [[ -n "$LAW_ENV" ]]; then
  [[ "${CLOUD_ISSUER:-}" =~ ^https://[a-z0-9.-]+$ && "$CLOUD_ISSUER" != https://dev.* ]] || { echo "ERRO: com LAW_ENV, informe CLOUD_ISSUER do Cloud de produção, sem barra final." >&2; exit 1; }
  [[ "${CLOUD_DB:-}" =~ ^[A-Za-z0-9_]+$ && "$CLOUD_DB" != fokuscloud_dev ]] || { echo "ERRO: com LAW_ENV, informe CLOUD_DB, o banco do Cloud de produção." >&2; exit 1; }
fi
ISSUER="${CLOUD_ISSUER:-https://dev.fokuscloud.com.br}"
CLOUD_DB="${CLOUD_DB:-fokuscloud_dev}"
ORG="${ORG:-tjba}"; ORG_NAME="${ORG_NAME:-Tribunal de Justiça da Bahia}"
UNIT="${UNIT:-1vcrime-ilheus}"; UNIT_NAME="${UNIT_NAME:-1ª Vara Crime de Ilhéus}"
[[ "$ISSUER" =~ ^https://[a-z0-9.-]+$ && "$CLOUD_DB" =~ ^[A-Za-z0-9_]+$ && "$ORG" =~ ^[a-z0-9-]+$ && "$UNIT" =~ ^[a-z0-9-]+$ ]] || { echo "ERRO: parâmetro inválido." >&2; exit 1; }
case "$ORG_NAME$UNIT_NAME" in *[\'\\]*) echo "ERRO: os nomes não podem ter apóstrofo nem barra invertida." >&2; exit 1;; esac

[ "$(id -u)" -eq 0 ] || { echo "ERRO: rode como root." >&2; exit 1; }
read -rsp "Senha do root do MySQL do servidor: " P; echo
q() { mysql --defaults-extra-file=<(printf '[client]\nuser=root\npassword=%s\n' "$P") --protocol=TCP -h 127.0.0.1 --batch --skip-column-names --default-character-set=utf8mb4 "$@"; }
read -rp "E-mail da conta no Fokus Cloud (${ISSUER}): " EMAIL
EMAIL="$(printf '%s' "$EMAIL" | tr '[:upper:]' '[:lower:]')"
case "$EMAIL" in *[!a-z0-9@._+-]*|"") echo "ERRO: e-mail inválido." >&2; exit 1;; esac
read -rp "Papel na unidade (administrator, lead ou server) [administrator]: " ROLE; ROLE="${ROLE:-administrator}"
case "$ROLE" in administrator|lead|server) ;; *) echo "ERRO: papel inválido." >&2; exit 1;; esac

SUB="$(q "$CLOUD_DB" -e "SELECT id FROM users WHERE LOWER(email) = '$EMAIL' AND status = 'ativa' LIMIT 1;")"
[ -n "$SUB" ] || { echo "ERRO: conta ativa não encontrada em ${CLOUD_DB}." >&2; exit 1; }
case "$SUB" in *[!A-Za-z0-9_-]*) echo "ERRO: identificador inesperado." >&2; exit 1;; esac

q "$DB" <<SQL
START TRANSACTION;
INSERT IGNORE INTO law_organizations (organization_id, display_name) VALUES ('$ORG', '$ORG_NAME');
INSERT IGNORE INTO law_units (organization_id, unit_id, display_name) VALUES ('$ORG', '$UNIT', '$UNIT_NAME');
INSERT IGNORE INTO law_module_entitlements (organization_id, module_code, status) VALUES ('$ORG', 'fokus_law', 'active');
INSERT INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id) VALUES ('$ISSUER', '$SUB', '$ORG', '$UNIT')
  ON DUPLICATE KEY UPDATE status = 'active';
INSERT INTO law_user_unit_roles (issuer, subject, organization_id, unit_id, role_code) VALUES ('$ISSUER', '$SUB', '$ORG', '$UNIT', '$ROLE')
  ON DUPLICATE KEY UPDATE status = 'active';
INSERT INTO law_user_unit_role_profiles (issuer, subject, organization_id, unit_id, profile_key, role_code) VALUES ('$ISSUER', '$SUB', '$ORG', '$UNIT', '$ROLE', '$ROLE')
  ON DUPLICATE KEY UPDATE role_code = VALUES(role_code);
UPDATE law_user_unit_roles r SET r.role_code = (SELECT p.role_code FROM law_user_unit_role_profiles p
  WHERE p.issuer = r.issuer AND p.subject = r.subject AND p.organization_id = r.organization_id AND p.unit_id = r.unit_id
  ORDER BY FIELD(p.role_code, 'judge', 'lead', 'server', 'administrator') LIMIT 1)
  WHERE r.issuer = '$ISSUER' AND r.subject = '$SUB' AND r.organization_id = '$ORG' AND r.unit_id = '$UNIT';
COMMIT;
SQL
unset P
echo "Acesso concedido: $SUB como $ROLE em $ORG/$UNIT (banco $DB)."
