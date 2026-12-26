#!/usr/bin/env bash
# Etapa 9 do plano de produção do Fokus Law (REI-694): apaga os dados fictícios da etapa 8, antes de entrar qualquer dado real.
#
# Rodar como root, a partir de uma cópia do repositório:
#   bash fokus/deploy/law-dev/limpar-testes.sh
#
# Esvazia o Law de produção, inclusive a auditoria dos testes, e mantém só a unidade, as pessoas com seus perfis, a assinatura
# enviada pelo Cloud e as tabelas públicas do CNJ. Não é preciso ligar a unidade de novo.
#
# Trava: só apaga se tudo o que existe for do roteiro de testes: os dois processos fictícios, nomes começados por TESTE, nada
# na Agenda nem no suporte, e no máximo duas contas que já entraram. Um único registro diferente e o comando para, sem alterar nada. Por isso ele deixa de funcionar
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
law_unit_profile law_unit_subscription law_unit_subscription_modules law_platform_notices
law_cnj_table_items law_cnj_sync_runs law_consumed_oidc_tokens law_internal_request_nonces"

die() { echo "PAROU: $*"; exit 1; }
[ $# -eq 0 ] || { echo "Uso: bash $0" >&2; exit 2; }
[ "$(id -u)" -eq 0 ] || die "rode como root."

q() { mysql --defaults-file="$ADMIN_CNF" --default-character-set=utf8mb4 -BN "$DB" "$@"; }
published="$(q -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = '$DB'
  AND table_name IN ('law_processes', 'law_people', 'law_audit_events', 'law_work_items')" 2>/dev/null)" \
  || die "não consegui entrar no MySQL. Nada foi alterado."
[ "$published" = 4 ] || die "o Law de produção não foi encontrado. Nada foi alterado."

# Motivos para não apagar: quantidade e descrição, sem mostrar nomes nem números. Cada tabela aparece uma vez só, porque a
# mesma consulta roda com todas as tabelas travadas. A tarefa de uma expedição não guarda o processo: ele está na expedição.
# Conta que só recebeu o acesso do Cloud e nunca entrou não gravou nada; ela fica, e aparece na lista antes da confirmação.
reasons_sql() {
  cat <<SQL
SELECT COUNT(*) AS n, 'processo fora do roteiro' AS what FROM law_processes WHERE cnj_digits NOT IN ($PROCESSES)
UNION ALL SELECT COUNT(*), 'pessoa sem TESTE no nome' FROM law_people WHERE full_name NOT LIKE 'TESTE%'
UNION ALL SELECT COUNT(*), 'modelo de tarefa sem TESTE no nome' FROM law_task_models WHERE name NOT LIKE 'TESTE%'
UNION ALL SELECT COUNT(*), 'modelo de expedição sem TESTE no nome' FROM law_expedition_templates WHERE name NOT LIKE 'TESTE%'
UNION ALL SELECT COUNT(*), 'rascunho de modelo sem TESTE' FROM law_expedition_template_drafts WHERE CAST(content AS CHAR) NOT LIKE '%TESTE%'
UNION ALL SELECT COUNT(*), 'tarefa sem processo' FROM law_work_items WHERE process_id IS NULL AND parent_item_id IS NULL
UNION ALL SELECT COUNT(*), 'setor criado além de Cartório e Gabinete' FROM law_sectors WHERE name NOT IN ('Cartório', 'Gabinete')
UNION ALL SELECT COUNT(*), 'data na Agenda' FROM law_unit_calendar_events
UNION ALL SELECT COUNT(*), 'afastamento na Agenda' FROM law_staff_absences
UNION ALL SELECT COUNT(*), 'pedido de afastamento' FROM law_staff_absence_requests
UNION ALL SELECT COUNT(*), 'substituição de chefia' FROM law_unit_substitutes
UNION ALL SELECT COUNT(*), 'convite de pessoa' FROM law_unit_invitations
UNION ALL SELECT COUNT(*), 'chamado de suporte' FROM law_support_tickets
UNION ALL SELECT COUNT(*), 'contato de avisos' FROM law_message_contacts
UNION ALL SELECT GREATEST(CAST(COUNT(DISTINCT actor_issuer, actor_subject) AS SIGNED) - $MAX_PEOPLE, 0), 'conta que já entrou, além das duas do teste'
  FROM law_audit_events WHERE action_code = 'auth.session.opened'
SQL
}
check() { { echo "SELECT * FROM ("; reasons_sql; echo ") AS reasons WHERE n > 0;"; } | q; }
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
echo "Ficam a unidade e estas contas, com os perfis:"
q -e "SELECT CONCAT('  ', CASE r.role_code WHEN 'administrator' THEN 'administrador' WHEN 'judge' THEN 'magistrado' WHEN 'lead' THEN 'chefia'
    WHEN 'server' THEN 'servidor' ELSE 'sem perfil' END, IF(a.status = 'active', '', ', sem acesso'),
    IF(EXISTS (SELECT 1 FROM law_audit_events AS e WHERE e.actor_issuer = a.issuer AND e.actor_subject = a.subject
      AND e.action_code = 'auth.session.opened'), ', já entrou', ', nunca entrou'))
  FROM law_user_unit_assignments AS a LEFT JOIN law_user_unit_roles AS r ON r.issuer = a.issuer AND r.subject = a.subject
    AND r.organization_id = a.organization_id AND r.unit_id = a.unit_id ORDER BY 1" || die "não consegui listar as contas. Nada foi alterado."
answer=""; read -rp "Digite apagar para continuar: " answer || true
[ "${answer,,}" = apagar ] || { echo "RESULTADO: cancelado. Nada foi alterado."; exit 0; }

echo "Fazendo a cópia do banco..."
"$SBIN/fokus-law-backup-prod" >/dev/null || die "a cópia do banco falhou. Nada foi alterado."
guard

kept="$(for table in $KEEP; do printf "'%s'," "$table"; done)"; kept="${kept%,}"
all="$(q -e "SELECT table_name FROM information_schema.tables WHERE table_schema = '$DB' AND table_type = 'BASE TABLE' ORDER BY table_name")" \
  || die "não consegui listar as tabelas. Nada foi alterado."
tables="$(q -e "SELECT table_name FROM information_schema.tables WHERE table_schema = '$DB'
  AND table_type = 'BASE TABLE' AND table_name NOT IN ($kept) ORDER BY table_name")" || die "não consegui listar as tabelas. Nada foi alterado."
grep -qx law_processes <<<"$tables" || die "a lista de tabelas veio incompleta. Nada foi alterado."
# Uma sessão só trava todas as tabelas, confere de novo e apaga: o que alguém gravar durante a cópia é visto pela conferência,
# e nada mais entra até o fim. Havendo motivo para parar, a subconsulta devolve várias linhas, o MySQL recusa (erro 1242) e o
# cliente encerra antes do primeiro TRUNCATE. A trava cai com a sessão.
# shellcheck disable=SC2001,SC2016
wipe() {
  echo "SET SESSION foreign_key_checks = 0; SET SESSION lock_wait_timeout = 30;"
  echo "LOCK TABLES $(sed 's/.*/`&` WRITE/' <<<"$all" | paste -sd,);"
  echo "SELECT (SELECT 1 FROM law_schema_migrations WHERE (SELECT SUM(n) FROM ("; reasons_sql; echo ") AS reasons) > 0) INTO @conferido;"
  echo "SELECT 'apagando';"
  sed 's/.*/TRUNCATE TABLE `&`;/' <<<"$tables"
  echo "UNLOCK TABLES;"
}
if ! progress="$(wipe | q 2>/dev/null)"; then
  [ -z "$progress" ] || die "a limpeza parou no meio. Rode este mesmo comando de novo; a cópia do banco está guardada."
  guard
  die "o Law estava em uso e as tabelas não puderam ser travadas. Nada foi alterado."
fi

left=0
while IFS= read -r table; do
  # A auditoria e as rotinas do sistema voltam a gravar logo em seguida; o que não pode sobrar é o conteúdo do teste.
  case "$table" in law_processes|law_people|law_work_items|law_task_models|law_expedition_templates|law_sectors)
    left=$((left + $(q -e "SELECT COUNT(*) FROM \`$table\`"))) ;; esac
done <<<"$tables"
[ "$left" -eq 0 ] || die "sobraram $left registros. Rode este mesmo comando de novo."
echo "RESULTADO: dados de teste apagados. A unidade e as contas continuam."
echo "Falta: entrar de novo no Law. A sessão aberta foi encerrada."
