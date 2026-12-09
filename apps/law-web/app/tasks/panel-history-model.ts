import type { LawStageHistoryEntry } from '@fokus/contracts';
import { personName } from './format';

const TIME_ZONE = 'America/Bahia';
const moment = new Intl.DateTimeFormat('pt-BR', {
  timeZone: TIME_ZONE,
  dateStyle: 'short',
  timeStyle: 'short',
});

export type PanelHistoryStage = { code: string; name: string };

/** Person directory entry used only to resolve the actor name. */
export type PanelHistoryMember = { subject: string; displayName: string | null };

/** Optional origin carried by the expedition payload in the frontend-first demo. */
export type PanelModelOriginSource =
  | { templateName: string; version: number; publishedAt: string }
  | null
  | undefined;

export type PanelHistoryEvent = {
  key: string;
  change: string;
  responsible: string;
  occurredAtLabel: string;
  reason: string | null;
};

export type PanelHistoryState = 'loading' | 'error' | 'forbidden' | 'empty' | 'ready';

export type PanelHistoryModel = {
  title: string;
  originLabel: string;
  state: PanelHistoryState;
  statusMessage: string | null;
  events: readonly PanelHistoryEvent[];
};

export type PanelHistoryInput = {
  entries: readonly LawStageHistoryEntry[] | null;
  failed: boolean;
  /** API error code when failed, e.g. work_item_not_found. */
  failureCode?: string | null;
  stages: readonly PanelHistoryStage[];
  /** Null when the profile cannot list people (no work.assign). */
  members: readonly PanelHistoryMember[] | null;
  /** Whether the item belongs to an expedition. */
  hasExpedition: boolean;
  /** Origin payload: object = version; null = without template; undefined = unavailable. */
  modelOrigin: PanelModelOriginSource;
  /** True while the origin request is in flight for an expedition item. */
  originLoading?: boolean;
  /** True when the expedition origin is outside the simulated access scope. */
  originDenied?: boolean;
};

function stageName(stages: readonly PanelHistoryStage[], code: string): string {
  return stages.find((stage) => stage.code === code)?.name ?? code;
}

/** Oldest first, stable on equal timestamps. */
export function sortHistoryEntries(
  entries: readonly LawStageHistoryEntry[],
): LawStageHistoryEntry[] {
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((left, right) => {
      const delta = Date.parse(left.entry.occurredAt) - Date.parse(right.entry.occurredAt);
      return delta !== 0 ? delta : left.index - right.index;
    })
    .map(({ entry }) => entry);
}

export function formatHistoryMoment(iso: string): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return iso;
  return moment.format(new Date(time));
}

export function changeDescription(
  entry: Pick<LawStageHistoryEntry, 'fromStage' | 'toStage'>,
  stages: readonly PanelHistoryStage[],
): string {
  return `${stageName(stages, entry.fromStage)} → ${stageName(stages, entry.toStage)}`;
}

export function responsibleLabel(
  actorSubject: string,
  members: readonly PanelHistoryMember[] | null,
): string {
  if (members === null) return 'Responsável não listável neste perfil';
  const member = members.find((item) => item.subject === actorSubject);
  if (member) return personName(member);
  return 'Responsável não identificado';
}

export function modelOriginLabel(
  hasExpedition: boolean,
  modelOrigin: PanelModelOriginSource,
  originLoading = false,
  originDenied = false,
): string {
  if (!hasExpedition) return 'Tarefa avulsa — sem modelo de expedição.';
  if (originLoading) return 'Carregando origem do modelo…';
  if (originDenied) {
    return 'Origem do modelo ocultada: expedição fora do escopo de acesso simulado.';
  }
  if (modelOrigin === undefined) {
    return 'Versão de origem do modelo indisponível neste detalhe.';
  }
  if (modelOrigin === null) return 'Expedição criada sem modelo.';
  return `Modelo “${modelOrigin.templateName}”, versão ${modelOrigin.version}, publicada em ${formatHistoryMoment(modelOrigin.publishedAt)}.`;
}

/**
 * Builds the readable change history for the task/expedition detail:
 * model origin, ordered synthetic events, empty and access-denied states.
 */
export function panelHistoryModel(input: PanelHistoryInput): PanelHistoryModel {
  const title = 'Histórico de alterações';
  const originLabel = modelOriginLabel(
    input.hasExpedition,
    input.modelOrigin,
    input.originLoading,
    input.originDenied,
  );

  if (input.failed) {
    const forbidden = input.failureCode === 'work_item_not_found'
      || input.failureCode === 'expedition_not_found'
      || input.failureCode === 'permission_denied';
    return {
      title,
      originLabel: forbidden
        ? 'Origem do modelo ocultada: item fora do escopo de acesso simulado.'
        : originLabel,
      state: forbidden ? 'forbidden' : 'error',
      statusMessage: forbidden
        ? 'O item não foi encontrado ou está fora do seu acesso. Nenhum conteúdo restrito é exibido.'
        : 'Não foi possível carregar o histórico.',
      events: [],
    };
  }

  if (!input.entries) {
    return {
      title,
      originLabel,
      state: 'loading',
      statusMessage: 'Carregando histórico…',
      events: [],
    };
  }

  if (input.entries.length === 0) {
    return {
      title,
      originLabel,
      state: 'empty',
      statusMessage: 'Nenhuma alteração registrada até agora.',
      events: [],
    };
  }

  const events = sortHistoryEntries(input.entries).map((entry, index) => ({
    key: `${entry.occurredAt}-${entry.fromStage}-${entry.toStage}-${index}`,
    change: changeDescription(entry, input.stages),
    responsible: responsibleLabel(entry.actorSubject, input.members),
    occurredAtLabel: formatHistoryMoment(entry.occurredAt),
    reason: entry.reason,
  }));

  return {
    title,
    originLabel,
    state: 'ready',
    statusMessage: null,
    events,
  };
}
