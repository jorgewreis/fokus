#!/usr/bin/env bash
# Dá a uma conta do Fokus Cloud DEV acesso à unidade da Vara no módulo (banco fokus_dev).
# Rodar como root no VPS: bash provision-member.sh   (pede a senha do root do MySQL e o e-mail)
# O vínculo por CPF é gravado pelo próprio módulo no primeiro login (claim assinado do Cloud).
set -euo pipefail
ISSUER=https://dev.fokuscloud.com.br
ORG=tjba
UNIT=1vcrime-ilheus

[ "$(id -u)" -eq 0 ] || { echo "ERRO: rode como root." >&2; exit 1; }
read -rsp "Senha do root do MySQL do servidor: " P; echo
q() { mysql --defaults-extra-file=<(printf '[client]\nuser=root\npassword=%s\n' "$P") --protocol=TCP -h 127.0.0.1 --batch --skip-column-names "$@"; }
read -rp "E-mail da conta no Fokus Cloud DEV: " EMAIL
EMAIL="$(printf '%s' "$EMAIL" | tr '[:upper:]' '[:lower:]')"
case "$EMAIL" in *[!a-z0-9@._+-]*|"") echo "ERRO: e-mail inválido." >&2; exit 1;; esac
read -rp "Papel na unidade (administrator, lead ou server) [administrator]: " ROLE; ROLE="${ROLE:-administrator}"
case "$ROLE" in administrator|lead|server) ;; *) echo "ERRO: papel inválido." >&2; exit 1;; esac

SUB="$(q fokuscloud_dev -e "SELECT id FROM users WHERE LOWER(email) = '$EMAIL' AND status = 'ativa' LIMIT 1;")"
[ -n "$SUB" ] || { echo "ERRO: conta ativa não encontrada no Cloud DEV." >&2; exit 1; }
case "$SUB" in *[!A-Za-z0-9_-]*) echo "ERRO: identificador inesperado." >&2; exit 1;; esac

q fokus_dev <<SQL
START TRANSACTION;
INSERT IGNORE INTO law_organizations (organization_id, display_name) VALUES ('$ORG', 'Tribunal de Justiça da Bahia');
INSERT IGNORE INTO law_units (organization_id, unit_id, display_name) VALUES ('$ORG', '$UNIT', '1ª Vara Crime de Ilhéus');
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
echo "Acesso concedido: $SUB como $ROLE em $ORG/$UNIT."
