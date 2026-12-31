import { LAW_CUSTODY_TYPE_LABELS, LAW_SEVERANCE_REASON_LABELS, type LawLinkedCustody, type LawProcessImportInput, type LawProcessImportPerson, type LawProcessImportPreview, type LawProcessLinkItem, type LawProcessSeveranceInput, type LawProcessSeveranceView, type LawSeveranceReason } from '@fokus/contracts';
import { LawApiError } from '../../lib/law-api';
import { plainDate } from './labels';

const failures: Record<string, string> = {
  invalid_cnj: 'Número CNJ inválido: o dígito verificador não confere.',
  process_not_found: 'Não foi possível usar este número. Confira-o ou fale com a chefia.',
  process_link_source_not_found: 'Processo de origem não encontrado, ou fora do sigilo do seu perfil.',
  process_link_same: 'Escolha outro processo: este é o próprio.',
  process_link_cycle: 'Este processo já veio depois do atual. A ligação inversa fecharia um círculo.',
  process_link_changed: 'Os dados mudaram enquanto você conferia. Confira de novo e confirme.',
  process_already_linked: 'Este número já está ligado a este processo de outra forma. Desfaça a ligação e tente de novo.',
  process_link_order: 'O processo escolhido é de fase posterior à deste. Abra-o e traga os dados por lá.',
  process_link_matter: 'Este número é de um processo de outra matéria, que não recebe réu, prisão nem crime. Confira-o.',
  process_link_severed: 'Este processo saiu do outro por desmembramento, e os dois seguem. Para levar mais alguém, abra o de origem e use Desmembrar com este mesmo número.',
  process_link_other_role: 'Um dos réus já está no processo de destino com outro papel. Corrija o papel dele lá e tente de novo.',
  severance_needs_both_sides: 'Deixe ao menos um réu em cada processo.',
  invalid_suspension_date: 'A data da suspensão não pode ser depois de hoje.',
  custody_already_active: 'Um dos réus já tem prisão ativa nos dois processos. Encerre a que não vale e tente de novo.',
  control_record_already_active: 'Uma das pessoas já está ativa na mesma lista de controle pelos dois processos. Encerre um dos registros e tente de novo.',
  control_list_archived: 'A lista de controle escolhida foi arquivada. Atualize a página.',
  defendant_underage: 'Uma das pessoas é menor de 18 anos e não pode ser ré neste processo.',
  role_not_offered: 'Uma das pessoas tem um papel que não existe na classe deste processo.',
  module_not_in_plan: 'O adicional Réus não está ativo na assinatura da unidade.',
  permission_denied: 'Seu perfil não permite ligar processos.',
};
export const linkFailure = (failure: unknown): string => (failure instanceof LawApiError ? failures[failure.code] : undefined) ?? 'Não foi possível concluir. Nada foi alterado.';

const names = new Intl.ListFormat('pt-BR', { type: 'conjunction' });
/** O que a linha do processo diz abaixo do número. */
export function linkNote(item: LawProcessLinkItem): string | null {
  const who = item.people.length > 0 ? names.format([...item.people]) : null;
  switch (item.relation) {
    case 'origin': return who && `${who} ${item.people.length === 1 ? 'ficou' : 'ficaram'} neste processo`;
    case 'severed': return ['Desmembrado', who].filter(Boolean).join(': ');
    case 'severed_from': return ['Processo desmembrado', who].filter(Boolean).join(': ');
    case 'sibling': return [item.reason ? 'Outro desmembrado' : 'Outra ação da mesma origem', who].filter(Boolean).join(': ');
    default: return null;
  }
}
export const reasonOf = (item: Pick<LawProcessLinkItem, 'reason'>): string | null => (item.reason ? LAW_SEVERANCE_REASON_LABELS[item.reason] : null);
export const isSupport = (item: Pick<LawProcessLinkItem, 'relation'>): boolean => item.relation === 'support' || item.relation === 'supported';

export const custodyLine = (custody: LawLinkedCustody): string => {
  const type = LAW_CUSTODY_TYPE_LABELS[custody.type];
  return `${/^pris/i.test(type) ? type : `Prisão: ${type.toLocaleLowerCase('pt-BR')}`}, desde ${plainDate(custody.startedOn)}`;
};
export const refusalText: Readonly<Record<NonNullable<LawProcessImportPerson['refusal']>, string>> = {
  role: 'Este papel não existe na classe deste processo', underage: 'Menor de 18 anos: não pode ser réu neste processo',
};

export type ImportDraft = Omit<LawProcessImportInput, 'people' | 'charges'> & { people: ReadonlySet<string>; charges: ReadonlySet<string> };
/** Tudo o que pode vir começa marcado. A origem de apoio nunca é arquivada, e a que a unidade escolheu como anterior só se ela marcar. */
export const importDraft = (preview: LawProcessImportPreview): ImportDraft => {
  const able = preview.people.filter((person) => person.refusal === null);
  return { cnj: preview.cnj, kind: preview.kind === 'support' ? 'support' : 'succession', people: new Set(able.map((person) => person.personId)), charges: new Set(able.flatMap((person) => person.charges.map((charge) => charge.id))),
    archive: preview.kind === 'succession' && preview.kinds.length === 1, subjects: preview.subjects.length > 0, priorities: preview.priorities.length > 0, secrecy: preview.secrecy !== null, shownSecrecy: preview.secrecy };
};
/** Relida a origem: se o sigilo dela mudou, a opção de subir o deste volta marcada. */
export const importCurrent = (draft: ImportDraft, preview: LawProcessImportPreview): ImportDraft => (
  draft.shownSecrecy === preview.secrecy ? draft : { ...draft, secrecy: preview.secrecy !== null, shownSecrecy: preview.secrecy });
/** O crime acompanha o réu: de quem não vem, ele não vem. Relida a origem, só segue o que ainda está nela. */
export const importInput = (draft: ImportDraft, preview: LawProcessImportPreview): LawProcessImportInput => ({
  ...draft, people: preview.people.filter((person) => person.refusal === null && draft.people.has(person.personId)).map((person) => person.personId),
  charges: preview.people.filter((person) => person.refusal === null && draft.people.has(person.personId)).flatMap((person) => person.charges.map((charge) => charge.id)).filter((id) => draft.charges.has(id)),
});
export function toggled(set: ReadonlySet<string>, id: string, on: boolean): ReadonlySet<string> {
  const next = new Set(set);
  if (on) next.add(id); else next.delete(id);
  return next;
}

export type SeveranceDraft = { cnj: string; reason: LawSeveranceReason; leaving: ReadonlySet<string>; others: ReadonlySet<string>; suspended: Readonly<Record<string, { startedOn: string; list: boolean }>> };
export const severanceDraft = (view: LawProcessSeveranceView): SeveranceDraft => ({ cnj: '', reason: 'absent', leaving: new Set(), others: new Set(view.others.filter((person) => person.suggested).map((person) => person.personId)), suspended: {} });
/** Relido o processo, a escolha segue valendo para quem ainda está nele. */
export function severanceCurrent(draft: SeveranceDraft, view: LawProcessSeveranceView): SeveranceDraft {
  const here = new Set(view.defendants.map((person) => person.personId));
  const able = (chosen: ReadonlySet<string>, people: readonly { personId: string; refusal: string | null }[]) => new Set(people.filter((person) => person.refusal === null && chosen.has(person.personId)).map((person) => person.personId));
  return { ...draft, leaving: able(draft.leaving, view.defendants), others: able(draft.others, view.others), suspended: Object.fromEntries(Object.entries(draft.suspended).filter(([personId]) => here.has(personId))) };
}
export function severanceProblem(draft: SeveranceDraft, view: LawProcessSeveranceView): string | null {
  if (draft.leaving.size === 0) return 'Escolha quem vai para o novo processo.';
  if (draft.leaving.size === view.defendants.length) return 'Deixe ao menos um réu neste processo.';
  if (draft.reason === 'absent' && Object.values(draft.suspended).some((item) => !item.startedOn)) return 'Informe a data da suspensão de cada réu marcado.';
  return null;
}
export const severanceInput = (draft: SeveranceDraft, listId: string | null): LawProcessSeveranceInput => ({
  cnj: draft.cnj.trim(), reason: draft.reason, defendants: [...draft.leaving], others: [...draft.others],
  // A suspensão do art. 366 só acompanha o motivo que a pede.
  suspended: draft.reason === 'absent' ? Object.entries(draft.suspended).map(([personId, item]) => ({ personId, startedOn: item.startedOn, listId: item.list ? listId : null })) : [],
});
