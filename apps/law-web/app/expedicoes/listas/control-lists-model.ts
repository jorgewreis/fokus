import type { LawControlListField, LawControlReport } from '@fokus/contracts';
import { addDays, daysBetween, formatCivilDay, monthStart, type CivilDay } from '../../../lib/dates';
import { LawApiError } from '../../../lib/law-api';

const failures: Record<string, string> = {
  control_list_name_taken: 'Já existe uma lista com esse nome, ativa ou arquivada.',
  control_list_custody_exists: 'A unidade já tem uma lista de réus presos ativa.',
  control_list_in_use: 'Um modelo de tarefa em uso, ou uma tarefa ainda aberta, inclui nesta lista ou a revisa. Tire a lista do modelo, em Modelos, e conclua as tarefas abertas antes de arquivá-la.',
  review_sector_not_found: 'O setor escolhido não está mais ativo. Escolha outro.',
  control_list_archived: 'A lista foi arquivada. Atualize a página.',
  control_list_not_found: 'A lista não existe mais. Atualize a página.',
  invalid_control_list: 'Confira a lista: nomes de coluna não se repetem, coluna de opção tem ao menos duas opções e é preciso ao menos um motivo de encerramento.',
  control_record_already_active: 'Esta pessoa já tem registro ativo nesta lista, neste processo.',
  control_record_not_found: 'O registro foi encerrado ou não está mais disponível. Atualize a página.',
  invalid_control_record: 'Confira as datas e os valores das colunas. Nenhuma data pode ser futura, o encerramento não pode ser anterior à data-base e a prorrogação precisa ser posterior a ela.',
  person_not_in_process: 'Esta pessoa não está mais vinculada ao processo.',
  process_not_found: 'Processo não encontrado. Confira o número ou cadastre o processo no Acervo.',
  invalid_cnj: 'O número do processo não é válido.',
  permission_denied: 'Seu perfil não permite esta ação.',
  control_report_not_configured: 'A lista ainda não gera relação. Defina o destinatário e as colunas nas configurações da lista.',
  invalid_report_period: 'Confira o período: a data final não pode ser futura nem anterior à inicial, e o limite é de um ano.',
  control_report_too_large: 'O período tem mais de 2.000 registros. Escolha um período menor.',
  control_report_too_many_columns: 'Com tantas colunas, algum texto não cabe na página do PDF. Desmarque uma ou mais informações nas configurações da lista.',
  control_report_unchanged: 'A relação aprovada deste período já tem estes mesmos dados. Não há o que retificar.',
  control_report_not_found: 'Esta versão não tem mais arquivo. Atualize a página.',
  control_report_decided: 'Esta versão já foi aprovada, devolvida ou substituída. Atualize a página.',
  document_reveal_required: 'O PDF mostra CPF, e seu perfil não pode ver documentos inteiros.',
  control_report_sending_changed: 'A situação do envio por e-mail mudou enquanto você conferia. Nada foi aprovado nem enviado. Atualize a página e confira de novo.',
  control_report_not_sendable: 'Esta versão não pode ser enviada agora: já foi enviada, está em envio ou o e-mail está desligado. Atualize a página.',
  control_report_outdated: 'Um registro ou a configuração da lista mudou depois do preparo, e esta versão perdeu a validade. Prepare uma nova.',
};
export const controlListFailure = (error: unknown): string => (error instanceof LawApiError ? failures[error.code] : undefined) ?? 'Não foi possível salvar. Nada foi alterado.';

/** Endereço do Poder Judiciário. Outro é aceito, com aviso na tela. */
export const isCourtEmail = (email: string): boolean => /@([a-z0-9-]+\.)+jus\.br$/i.test(email.trim());

const sendFailures: Record<string, string> = {
  smtp_auth: 'o servidor de e-mail recusou a conta de envio', smtp_connection: 'não houve conexão com o servidor de e-mail', smtp_timeout: 'o servidor de e-mail não respondeu a tempo',
  smtp_tls: 'a conexão cifrada com o servidor de e-mail falhou', smtp_recipient_rejected: 'o endereço do destinatário foi recusado', smtp_rejected: 'o servidor recusou a mensagem',
  file_mismatch: 'o arquivo guardado não confere com o aprovado', interrupted: 'o servidor foi reiniciado durante o envio', superseded: 'uma versão mais nova foi aprovada antes',
};
export const sendFailure = (code: string | null): string => (code ? sendFailures[code] : undefined) ?? 'o servidor de e-mail não concluiu o envio';

/** Nome da relação pelo período. O mês fechado sai por extenso. */
export function reportName(report: Pick<LawControlReport, 'from' | 'to' | 'monthly' | 'rectifies'>): string {
  const kind = report.rectifies === null ? 'Relação' : 'Relação retificadora';
  return report.monthly ? `${kind} de ${formatCivilDay(report.from, { month: 'long', year: 'numeric' })}` : `${kind} de ${formatCivilDay(report.from)} a ${formatCivilDay(report.to)}`;
}
/** O mês anterior inteiro, o período mais comum. */
export function previousMonth(today: CivilDay): { from: CivilDay; to: CivilDay } {
  const from = monthStart(today, -1);
  return { from, to: addDays(monthStart(today), -1) };
}

export type ReviewTone = 'overdue' | 'upcoming' | 'later' | 'none';
/** Data da próxima revisão com a distância até ela. A cor acompanha o texto, nunca o substitui. */
export function reviewStatus(next: CivilDay | null, today: CivilDay, alertDays: number | null): { tone: ReviewTone; text: string } {
  if (!next) return { tone: 'none', text: 'Sem revisão' };
  const days = daysBetween(today, next);
  const plural = (count: number) => `${count} ${count === 1 ? 'dia' : 'dias'}`;
  const distance = days < 0 ? `vencida há ${plural(-days)}` : days === 0 ? 'vence hoje' : `em ${plural(days)}`;
  return { tone: days < 0 ? 'overdue' : days <= (alertDays ?? 0) ? 'upcoming' : 'later', text: `${formatCivilDay(next)}, ${distance}` };
}

/** A tarefa de revisão, aberta na lista de tarefas pelo número do processo. */
export const reviewTaskHref = (cnj: string, taskId: string): string => `/expedicoes/tarefas?espaco=todos&q=${encodeURIComponent(cnj)}&abrir=${encodeURIComponent(taskId)}`;

export function fieldText(field: LawControlListField, value: string | boolean | null | undefined): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  return field.type === 'date' ? formatCivilDay(value) : value;
}

/** As colunas seguem os registros à vista, não o filtro: ao trocá-lo, os anteriores ficam na tela até a resposta chegar. */
export const recordsAreClosed = (items: ReadonlyArray<{ closedOn: string | null }>): boolean => items.length > 0 && items.every((item) => item.closedOn !== null);
