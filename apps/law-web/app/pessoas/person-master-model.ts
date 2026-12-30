import {
  LAW_CONTACT_SOURCE_LABELS, LAW_PERSON_DUPLICATE_REASON_LABELS,
  type LawPersonDuplicateReason, type LawPersonMerge,
} from '@fokus/contracts';
import { courtDay } from '../../lib/dates';
import type { ProvenanceDraft } from './person-form-model';

/** Pessoa mestre (REI-842): regras de tela, sem React, para os testes. */

/** Só quem lê todos os graus (juiz e chefe) marca o sigilo da pessoa, como no processo. */
export const canSetConfidentiality = (role: string | null | undefined): boolean => role === 'judge' || role === 'lead';

export const duplicateReasonsText = (reasons: readonly LawPersonDuplicateReason[]): string =>
  reasons.map((reason) => LAW_PERSON_DUPLICATE_REASON_LABELS[reason] ?? reason).join('; ');

const MOVED_LABELS: Record<string, [string, string]> = {
  documents: ['documento', 'documentos'], addresses: ['endereço', 'endereços'], phones: ['telefone', 'telefones'],
  whatsapps: ['canal WhatsApp', 'canais WhatsApp'], emails: ['e-mail', 'e-mails'], processes: ['processo', 'processos'],
  affiliations: ['vínculo', 'vínculos'], subordinates: ['órgão subordinado', 'órgãos subordinados'],
  custodies: ['registro de prisão', 'registros de prisão'], controlRecords: ['registro em lista de controle', 'registros em listas de controle'],
  charges: ['imputação', 'imputações'], labels: ['profissão ou etiqueta', 'profissões e etiquetas'],
};

/** "2 telefones, 1 processo": o que a unificação trouxe para a ficha que ficou. */
export function mergeMovedText(moved: LawPersonMerge['moved']): string {
  const parts = Object.entries(moved).filter(([, count]) => count > 0)
    .map(([key, count]) => `${count} ${(MOVED_LABELS[key] ?? [key, key])[count === 1 ? 0 : 1]}`);
  return parts.length ? parts.join(', ') : 'nada além do que já havia';
}

const brDate = (day: string): string => day.split('-').reverse().join('/');

/** "Polícia ou inquérito · informado por DT Ilhéus em 10/12/2026 · conferido em 12/12/2026". */
export function provenanceText(row: Partial<ProvenanceDraft>): string | null {
  if (!row.source) return null;
  const parts: string[] = [LAW_CONTACT_SOURCE_LABELS[row.source]];
  const by = row.informedBy?.trim();
  if (by || row.informedAt) parts.push(['informado', by ? `por ${by}` : '', row.informedAt ? `em ${brDate(row.informedAt)}` : ''].filter(Boolean).join(' '));
  if (row.verifiedAt) parts.push(`conferido em ${brDate(courtDay(row.verifiedAt))}`);
  return parts.join(' · ');
}

/** O motivo da unificação fica no registro dela: de 5 a 500 caracteres. */
export const mergeReasonProblem = (reason: string): string | null => {
  const text = reason.trim();
  if (text.length < 5) return 'Explique em ao menos 5 caracteres por que são a mesma pessoa.';
  if (text.length > 500) return 'O motivo tem no máximo 500 caracteres.';
  return null;
};

export const mergeFailures: Record<string, string> = {
  merge_documents: 'As duas fichas têm CPF ou CNPJ diferentes. Confira nos autos antes de unificar.',
  merge_process_role: 'As duas atuam no mesmo processo com papéis diferentes. Ajuste o vínculo no processo antes de unificar.',
  merge_custody: 'As duas têm registro ativo no mesmo processo, de prisão ou em lista de controle. Encerre um deles antes de unificar.',
  merge_list_full: 'Uma das listas passaria de 10 itens. Retire os contatos repetidos ou antigos antes de unificar.',
  merge_nature: 'Só se unificam pessoas da mesma natureza (física com física, jurídica com jurídica).',
  merge_same_person: 'Escolha outra ficha para unificar.',
  merge_not_found: 'Esta unificação não está mais registrada.',
  merge_already_undone: 'Esta unificação já foi desfeita.',
  merge_undo_conflict: 'Não foi possível desfazer: a ficha que ficou saiu do cadastro ou a outra já voltou.',
  person_not_found: 'Uma das fichas não está mais no cadastro da unidade. Atualize a lista.',
  organ_too_deep: 'Com os subordinados da outra ficha, a estrutura de órgãos passaria de 6 níveis.',
  organ_cycle: 'Os subordinados da outra ficha formariam um ciclo na estrutura de órgãos.',
  permission_denied: 'Seu perfil não permite unificar contatos.',
};
