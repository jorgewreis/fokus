import type { LawPendingSignature } from '@fokus/contracts';
import { formatCourtMoment } from '../../lib/dates';


/** Pendência de assinatura: aguarda, já registrada ou bloqueada neste perfil. */
export type SignatureOutcome = 'waiting' | 'registered' | 'blocked';

export const signatureOutcomeLabels: Record<SignatureOutcome, string> = {
  waiting: 'Aguardando',
  registered: 'Registrada',
  blocked: 'Bloqueada',
};

/**
 * Campos opcionais só no piloto frontend-first. A API real omite-os e devolve
 * apenas pendências abertas; o modelo deriva o resto das permissões simuladas.
 */
export type SignatureDemoFields = {
  outcome?: SignatureOutcome;
  closedAt?: string | null;
  closedBy?: string | null;
  blockReason?: string | null;
};

type SignerFields = Pick<LawPendingSignature, 'signerName' | 'isDesignatedSigner'>;

/** Quem monta a pendência a partir da tarefa aberta não conhece o assinante: sem os campos dele, vale como a do indicado. */
export type SignatureListSource = Omit<LawPendingSignature, keyof SignerFields> & Partial<SignerFields> & SignatureDemoFields;

export type SignaturePermissions = {
  /** `work.update` na simulação — sem isso a baixa não pode ser registrada. */
  canComplete: boolean;
};

export type SignatureHistoryEvent = {
  key: string;
  label: string;
  atLabel: string;
};

export type SignatureStageModel = {
  outcome: SignatureOutcome;
  statusLabel: string;
  nextStep: string;
  blockReason: string | null;
  history: readonly SignatureHistoryEvent[];
  disclaimer: string;
  canRegisterCompletion: boolean;
  accessibleStatus: string;
};

export const SIGNATURE_DISCLAIMER =
  'Controle gerencial: o Fokus não assina, não envia e não armazena a peça. A assinatura ocorre só no sistema de origem.';

export const REQUEST_SIGNATURE_SUBMIT_LABEL = 'Registrar pedido de assinatura';

function formatMoment(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return iso;
  return formatCourtMoment(time);
}

export function resolveSignatureOutcome(
  item: Pick<SignatureListSource, 'outcome' | 'closedAt' | 'isDesignatedSigner'>,
  permissions: SignaturePermissions,
): SignatureOutcome {
  if (item.outcome) return item.outcome;
  if (item.closedAt) return 'registered';
  if (!permissions.canComplete) return 'blocked';
  if (item.isDesignatedSigner === false) return 'blocked';
  return 'waiting';
}

export function signatureBlockReason(
  item: Pick<SignatureListSource, 'blockReason' | 'isDesignatedSigner' | 'closedAt'>,
  permissions: SignaturePermissions,
  outcome: SignatureOutcome,
): string | null {
  if (outcome !== 'blocked') return null;
  if (item.blockReason?.trim()) return item.blockReason.trim();
  if (!permissions.canComplete) {
    return 'Seu perfil simulado não tem permissão para registrar a baixa.';
  }
  if (item.isDesignatedSigner === false) {
    return 'A baixa cabe à magistrada indicada; este perfil só consulta a pendência.';
  }
  return 'A baixa está bloqueada neste perfil simulado.';
}

export function signatureNextStep(
  outcome: SignatureOutcome,
  item: Pick<SignatureListSource, 'systemName' | 'isDesignatedSigner'>,
  permissions: SignaturePermissions,
): string {
  if (outcome === 'registered') {
    return 'Baixa já registrada. A tarefa encerrou nesta etapa; o documento permanece só no sistema de origem.';
  }
  if (outcome === 'blocked') {
    if (!permissions.canComplete) {
      return 'Peça a uma magistrada com permissão de atualização para registrar a baixa após assinar fora do Fokus.';
    }
    if (item.isDesignatedSigner === false) {
      return 'Aguarde a magistrada indicada registrar a baixa; o Fokus não assina por você.';
    }
    return 'Consulte a chefia: a baixa permanece bloqueada neste perfil simulado.';
  }
  return `Assine em «${item.systemName}» (fora do Fokus) e, depois, registre a baixa aqui. O Fokus não assina nem envia a peça.`;
}

export function signatureHistoryEvents(
  item: Pick<SignatureListSource, 'id' | 'requestedAt' | 'requestedBy' | 'systemName' | 'closedAt' | 'closedBy'>,
): SignatureHistoryEvent[] {
  const events: SignatureHistoryEvent[] = [];
  const requested = formatMoment(item.requestedAt);
  events.push({
    key: `${item.id}-requested`,
    label: item.requestedBy
      ? `Pedido registrado por ${item.requestedBy} para assinatura em «${item.systemName}»`
      : `Pedido registrado para assinatura em «${item.systemName}»`,
    atLabel: requested ?? item.requestedAt,
  });
  const closed = formatMoment(item.closedAt);
  if (item.closedAt && closed) {
    events.push({
      key: `${item.id}-closed`,
      label: item.closedBy
        ? `Baixa registrada por ${item.closedBy} (sem armazenamento da peça)`
        : 'Baixa registrada (sem armazenamento da peça)',
      atLabel: closed,
    });
  }
  return events;
}

/**
 * Modelo legível da pendência de assinatura: situação, próximo passo,
 * histórico sintético e limites do perfil simulado.
 */
export function signatureStageModel(
  item: SignatureListSource,
  permissions: SignaturePermissions,
): SignatureStageModel {
  const outcome = resolveSignatureOutcome(item, permissions);
  const blockReason = signatureBlockReason(item, permissions, outcome);
  const statusLabel = signatureOutcomeLabels[outcome];
  const nextStep = signatureNextStep(outcome, item, permissions);
  const history = signatureHistoryEvents(item);
  const canRegisterCompletion = outcome === 'waiting' && permissions.canComplete
    && item.isDesignatedSigner !== false;

  return {
    outcome,
    statusLabel,
    nextStep,
    blockReason,
    history,
    disclaimer: SIGNATURE_DISCLAIMER,
    canRegisterCompletion,
    accessibleStatus: blockReason
      ? `${statusLabel}. ${blockReason}`
      : `${statusLabel}. ${nextStep}`,
  };
}

/** Resumo da etapa no detalhe da tarefa, com permissões simuladas. */
export function signatureDetailModel(input: {
  /** Espaço da tarefa; o resumo do detalhe não escreve nada com ele. */
  spaceId?: string;
  stageCode: string;
  stageCategory: string;
  systemName?: string | null;
  requestedBy?: string | null;
  requestedAt?: string | null;
  closedAt?: string | null;
  closedBy?: string | null;
  canComplete: boolean;
  isDesignatedSigner?: boolean;
}): SignatureStageModel | null {
  const inSignature = input.stageCode === 'awaiting_signature';
  const completedViaSignature = input.stageCategory === 'completed' && Boolean(input.closedAt);
  if (!inSignature && !completedViaSignature) return null;

  const synthetic: SignatureListSource = {
    id: 'detail-signature',
    spaceId: input.spaceId ?? '',
    workItemId: 'detail',
    title: 'Assinatura',
    expeditionTitle: null,
    cnj: '',
    confidentialityLevel: 0,
    systemName: input.systemName?.trim() || 'Sistema externo sintético',
    requestedBy: input.requestedBy ?? null,
    requestedAt: input.requestedAt ?? new Date(0).toISOString(),
    dueAt: null,
    closedAt: input.closedAt ?? null,
    closedBy: input.closedBy ?? null,
    isDesignatedSigner: input.isDesignatedSigner,
    outcome: completedViaSignature ? 'registered' : undefined,
  };

  return signatureStageModel(synthetic, { canComplete: input.canComplete });
}
