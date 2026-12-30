#!/usr/bin/env bash
# Etapa 7 do plano de produção do Fokus Law, depois da primeira publicação (REI-694): cria a unidade no Law vazio.
#
# Rodar como root, a partir de uma cópia do repositório:
#   bash fokus/deploy/law-dev/unidade-producao.sh
#
# Cria a organização, a unidade, o direito de uso do módulo e o espaço de trabalho Expedições. Pessoas não entram por aqui:
# no Cloud Admin, na ficha da empresa, "Ligar ao Law" escolhe esta unidade e envia o plano e as pessoas dela.
# Só acrescenta o que falta; pode ser repetido e nunca muda nem apaga o que já existe. Outra unidade usa ORG, ORG_NAME, UNIT
# e UNIT_NAME, como em provision-member.sh.
set -euo pipefail

DB=fokus_prod
ADMIN_CNF="${FOKUS_ROOT:-/root}/.fokus-restore-admin.cnf"
ORG="${ORG:-tjba}"; ORG_NAME="${ORG_NAME:-Tribunal de Justiça da Bahia}"
UNIT="${UNIT:-1vcrime-ilheus}"; UNIT_NAME="${UNIT_NAME:-1ª Vara Crime de Ilhéus}"

die() { echo "PAROU: $*"; exit 1; }
[ $# -eq 0 ] || { echo "Uso: bash $0" >&2; exit 2; }
[ "$(id -u)" -eq 0 ] || die "rode como root."
# O espaço de trabalho leva o nome da unidade, e a coluna aceita 64 caracteres.
[[ "$ORG" =~ ^[a-z0-9][a-z0-9-]{0,63}$ && "$UNIT" =~ ^[a-z0-9][a-z0-9-]{0,51}$ ]] || die "código de organização ou unidade inválido."
case "$ORG_NAME$UNIT_NAME" in *[\'\\]*) die "os nomes não podem ter apóstrofo nem barra invertida." ;; esac

q() { mysql --defaults-file="$ADMIN_CNF" --default-character-set=utf8mb4 -BN "$DB" "$@"; }
tables="$(q -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = '$DB'
  AND table_name IN ('law_organizations', 'law_units', 'law_module_entitlements', 'law_work_spaces')" 2>/dev/null)" \
  || die "não consegui entrar no MySQL. Rode antes: bash fokus/deploy/law-dev/copias-producao.sh"
[ "$tables" = 4 ] || die "o Law de produção ainda não foi publicado. Nada foi alterado."

found() { # Quantas das quatro partes já existem.
  q -e "SELECT (SELECT COUNT(*) FROM law_organizations WHERE organization_id = '$ORG')
    + (SELECT COUNT(*) FROM law_units WHERE organization_id = '$ORG' AND unit_id = '$UNIT')
    + (SELECT COUNT(*) FROM law_module_entitlements WHERE organization_id = '$ORG' AND module_code = 'fokus_law')
    + (SELECT COUNT(*) FROM law_work_spaces WHERE organization_id = '$ORG' AND unit_id = '$UNIT' AND code = 'expedicoes')"
}
[ "$(found)" != 4 ] || { echo "RESULTADO: a unidade já existe. Nada foi alterado."; exit 0; }

echo "Será criada no Law de produção:"
echo "  $UNIT_NAME"
echo "  $ORG_NAME"
read -rp "Digite sim para criar: " answer || answer=""
[ "${answer,,}" = sim ] || { echo "RESULTADO: cancelado. Nada foi alterado."; exit 0; }

q <<SQL || die "o MySQL recusou a criação. Nada foi alterado."
START TRANSACTION;
INSERT INTO law_organizations (organization_id, display_name) SELECT '$ORG', '$ORG_NAME'
  WHERE NOT EXISTS (SELECT 1 FROM law_organizations WHERE organization_id = '$ORG');
INSERT INTO law_units (organization_id, unit_id, display_name) SELECT '$ORG', '$UNIT', '$UNIT_NAME'
  WHERE NOT EXISTS (SELECT 1 FROM law_units WHERE organization_id = '$ORG' AND unit_id = '$UNIT');
INSERT INTO law_module_entitlements (organization_id, module_code, status) SELECT '$ORG', 'fokus_law', 'active'
  WHERE NOT EXISTS (SELECT 1 FROM law_module_entitlements WHERE organization_id = '$ORG' AND module_code = 'fokus_law');
INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
  SELECT '$ORG', '$UNIT', 'expedicoes-$UNIT', 'expedicoes', 'Expedições', 'active'
  WHERE NOT EXISTS (SELECT 1 FROM law_work_spaces WHERE organization_id = '$ORG' AND unit_id = '$UNIT' AND code = 'expedicoes');
COMMIT;
SQL
[ "$(found)" = 4 ] || die "a criação não foi confirmada."
echo "RESULTADO: unidade criada, ainda sem pessoas."
echo "Falta: no Cloud Admin, na ficha da empresa, ligar a unidade ao Law; e, no Law, a gestão importar a competência em Sistema, Unidade."
