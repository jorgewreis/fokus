import type { LawExpeditionTemplate } from '@fokus/contracts';
import { LawApiError } from '../../lib/law-api';

export const statusNames: Record<LawExpeditionTemplate['status'], string> = { active: 'Publicado', archived: 'Arquivado' };

export const failureMessages: Record<string, string> = {
  permission_denied: 'Seu perfil não permite alterar modelos de expedição.',
  expedition_template_not_found: 'O modelo não existe mais ou já está arquivado.',
  invalid_expedition_template: 'Há dados inválidos no modelo. Revise nomes, títulos e prazos.',
  template_draft_conflict: 'Outra pessoa já tem um rascunho deste modelo. Volte à lista e abra o rascunho dela.',
  task_model_name_taken: 'Já existe uma tarefa com esse nome. Escolha-a na lista.',
  document_type_not_found: 'O tipo de documento escolhido não existe mais. Escolha outro.',
  invalid_task_model: 'Confira o nome, o prazo e os pontos da tarefa.',
  workspace_not_found: 'O espaço de Gestão de Expedições não está ativo.',
  template_archived_in_use: 'O modelo já foi usado em expedições, então foi arquivado em vez de excluído.',
  work_item_closed: 'A expedição já foi encerrada e não aceita migração.',
  work_item_not_found: 'A expedição não existe mais ou o seu perfil não a enxerga.',
  expedition_catalog_unavailable: 'O catálogo de tarefas do espaço está incompleto. Reabra a configuração do espaço e tente de novo.',
  hierarchy_rule_limit: 'A migração passaria do limite de tarefas permitido pela hierarquia.',
  invalid_assignee: 'Nenhuma regra de alocação resolveu um responsável para a tarefa nova.',
};

export const messageFor = (error: unknown): string =>
  (error instanceof LawApiError ? failureMessages[error.code] : undefined) ?? 'Não foi possível concluir. Tente novamente.';

export const templatesPath = (spaceId: string) => `/workspaces/${encodeURIComponent(spaceId)}/expedition-templates`;
export const draftsPath = (spaceId: string) => `/workspaces/${encodeURIComponent(spaceId)}/expedition-template-drafts`;
