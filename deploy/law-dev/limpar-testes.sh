#!/usr/bin/env bash
# Etapa 9 do plano de produção do Fokus Law (REI-694): apaga os dados fictícios da etapa 8, antes de entrar qualquer dado real.
#
# Rodar como root, a partir de uma cópia do repositório:
#   bash fokus/deploy/law-dev/limpar-testes.sh
#
# Esvazia o Law de produção, inclusive a auditoria dos testes, e mantém só a unidade, as pessoas com seus perfis, a assinatura
# enviada pelo Cloud e as tabelas públicas do CNJ. Não é preciso ligar a unidade de novo.
#
# Trava: só apaga se tudo o que existe for do roteiro de testes: os dois processos fictícios, nomes começados por TESTE e no
# máximo as duas contas usadas. Um único registro diferente e o comando para, sem alterar nada. Por isso ele deixa de funcionar
# sozinho quando entra o primeiro dado real. Antes de apagar, faz e confere uma cópia do banco e pede confirmação por escrito.
# A auditoria não aceita exclusão linha a linha (migração 022); o esvaziamento (TRUNCATE) é próprio desta etapa.
set -euo pipefail

DB=fokus_prod
ADMIN_CNF="${FOKUS_ROOT:-/root}/.fokus-restore-admin.cnf"
SBIN="${FOKUS_SBIN:-/usr/local/sbin}"
PROCESSES="'99999011020268059999','99999029220268059999'"
MAX_PEOPLE=2
# O que fica. Tudo o que não estiver aqui é esvaziado.
KEEP="law_schema_migrations law_organizations law_units law_module_entitlements law_work_spaces
law_user_unit_assignments law_user_unit_roles law_user_unit_role_profiles law_user_active_profile law_user_identity_links
law_user_permission_overrides law_unit_role_profiles law_unit_role_profile_permission_overrides
law_unit_subscription law_unit_subscription_modules law_platform_notices
law_cnj_table_items law_cnj_sync_runs law_consumed_oidc_tokens law_internal_request_nonces"

die() { echo "PAROU: $*"; exit 1; }
[ $# -eq 0 ] || { echo "Uso: bash $0" >&2; exit 2; }
[ "$(id -u)" -eq 0 ] || die "rode como root."

q() { mysql --defaults-file="$ADMIN_CNF" --default-character-set=utf8mb4 -BN "$DB" "$@"; }
published="$(q -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = '$DB'
  AND table_name IN ('law_processes', 'law_people', 'law_audit_events', 'law_work_items')" 2>/dev/null)" \
  || die "não consegui entrar no MySQL. Nada foi alterado."
[ "$published" = 4 ] || die "o Law de produção não foi encontrado. Nada foi alterado."

check() { # Uma linha por motivo para não apagar: quantidade e descrição, sem mostrar nomes nem números.
  q <<SQL
SELECT * FROM (
  SELECT COUNT(*) AS n, 'processo fora do roteiro' AS what FROM law_processes WHERE cnj_digits NOT IN ($PROCESSES)
  UNION ALL SELECT COUNT(*), 'pessoa sem TESTE no nome' FROM law_people WHERE full_name NOT LIKE 'TESTE%'
  UNION ALL SELECT COUNT(*), 'modelo de tarefa sem TESTE no nome' FROM law_task_models WHERE name NOT LIKE 'TESTE%'
  UNION ALL SELECT COUNT(*), 'modelo de expedição sem TESTE no nome' FROM law_expedition_templates WHERE name NOT LIKE 'TESTE%'
  UNION ALL SELECT COUNT(*), 'tarefa sem processo' FROM law_work_items WHERE process_id IS NULL
  UNION ALL SELECT GREATEST(COUNT(DISTINCT issuer, subject) - $MAX_PEOPLE, 0), 'conta com acesso além das duas do teste'
    FROM law_user_unit_assignments
) AS reasons WHERE n > 0;
SQL
}
guard() {
  local reasons
  reasons="$(check)" || die "não consegui conferir os dados. Nada foi alterado."
  [ -z "$reasons" ] || { echo "Há dados que não são do teste:"; sed -E 's/^([0-9]+)\t/  \1 /' <<<"$reasons"; die "nada foi alterado."; }
}
guard

read -r processes people items events < <(q -e "SELECT (SELECT COUNT(*) FROM law_processes), (SELECT COUNT(*) FROM law_people),
  (SELECT COUNT(*) FROM law_work_items), (SELECT COUNT(*) FROM law_audit_events)")
echo "Só há dados de teste no Law de produção."
echo "Serão apagados, sem volta:"
echo "  $processes processos"
echo "  $people pessoas dos contatos"
echo "  $items tarefas e expedições"
echo "  $events linhas da auditoria"
echo "  e os modelos, setores e ajustes."
echo "Ficam a unidade, as contas e os perfis."
answer=""; read -rp "Digite apagar para continuar: " answer || true
[ "${answer,,}" = apagar ] || { echo "RESULTADO: cancelado. Nada foi alterado."; exit 0; }

echo "Fazendo a cópia do banco..."
"$SBIN/fokus-law-backup-prod" >/dev/null || die "a cópia do banco falhou. Nada foi alterado."
# A confirmação e a cópia levam tempo: confere de novo, para não apagar o que tenha entrado nesse meio-tempo.
guard

kept="$(for table in $KEEP; do printf "'%s'," "$table"; done)"; kept="${kept%,}"
tables="$(q -e "SELECT table_name FROM information_schema.tables WHERE table_schema = '$DB'
  AND table_type = 'BASE TABLE' AND table_name NOT IN ($kept) ORDER BY table_name")" || die "não consegui listar as tabelas. Nada foi alterado."
grep -qx law_processes <<<"$tables" || die "a lista de tabelas veio incompleta. Nada foi alterado."
# shellcheck disable=SC2001,SC2016
{ echo "SET SESSION foreign_key_checks = 0;"; sed 's/.*/TRUNCATE TABLE `&`;/' <<<"$tables"; } | q \
  || die "a limpeza parou no meio. Rode este mesmo comando de novo; a cópia do banco está guardada."

left=0
while IFS= read -r table; do
  # A auditoria e as rotinas do sistema voltam a gravar logo em seguida; o que não pode sobrar é o conteúdo do teste.
  case "$table" in law_processes|law_people|law_work_items|law_task_models|law_expedition_templates|law_sectors)
    left=$((left + $(q -e "SELECT COUNT(*) FROM \`$table\`"))) ;; esac
done <<<"$tables"
[ "$left" -eq 0 ] || die "sobraram $left registros. Rode este mesmo comando de novo."
echo "RESULTADO: dados de teste apagados. A unidade e as contas continuam."
echo "Falta: entrar de novo no Law. A sessão aberta foi encerrada."
