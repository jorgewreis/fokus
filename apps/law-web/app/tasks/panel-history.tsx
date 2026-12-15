'use client';

import type { LawExpedition, LawStageHistoryEntry } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { LawApiError } from '../../lib/law-api';
import { lawQuery } from '../../lib/law-query';
import {
  panelHistoryModel,
  type PanelHistoryMember,
  type PanelHistoryStage,
  type PanelModelOriginSource,
} from './panel-history-model';
import { GlyphText } from '../law-icons';
import './panel-history.css';

export type { PanelHistoryModel, PanelHistoryEvent } from './panel-history-model';
export { panelHistoryModel } from './panel-history-model';

/** Expedition payload may carry a frontend-first modelOrigin for the detail demo. */
type ExpeditionWithOrigin = LawExpedition & {
  modelOrigin?: PanelModelOriginSource;
};

export type PanelHistoryProps = {
  historyPath: string;
  stages: readonly PanelHistoryStage[];
  members: readonly PanelHistoryMember[] | null;
  /** When set, the panel loads the expedition to show the model origin version. */
  expeditionPath?: string | null;
};

export function PanelHistory({ historyPath, stages, members, expeditionPath = null }: PanelHistoryProps) {
  // O histórico muda a cada gravação no painel: staleTime 0 mostra o que já está no cache e relê ao abrir, como antes.
  const history = useQuery({ ...lawQuery<LawStageHistoryEntry[]>(historyPath), staleTime: 0 });
  const origin = useQuery({ ...lawQuery<ExpeditionWithOrigin>(expeditionPath ?? ''), enabled: Boolean(expeditionPath) });

  const failed = history.isError && !history.data;
  const entries = history.data ?? null;
  const failureCode = failed && history.error instanceof LawApiError ? history.error.code : null;

  // Real API payloads omit modelOrigin; the E2E demo may inject it.
  const modelOrigin = origin.data && Object.prototype.hasOwnProperty.call(origin.data, 'modelOrigin')
    ? origin.data.modelOrigin ?? null
    : undefined;
  // Keep stage events visible; only hide origin details outside the simulated scope.
  const originDenied = origin.isError && origin.error instanceof LawApiError
    && (origin.error.code === 'expedition_not_found' || origin.error.code === 'permission_denied' || origin.error.code === 'work_item_not_found');
  const originLoading = Boolean(expeditionPath) && !origin.data && !origin.isError;

  const model = panelHistoryModel({
    entries,
    failed,
    failureCode,
    stages,
    members,
    hasExpedition: Boolean(expeditionPath),
    modelOrigin,
    originLoading,
    originDenied: expeditionPath ? originDenied : undefined,
  });

  return (
    <section aria-label={model.title} className="panel-change-history">
      <h3>{model.title}</h3>
      <p className="panel-change-history__origin" role="status">{model.originLabel}</p>
      {model.statusMessage && (
        <p
          className={model.state === 'error' || model.state === 'forbidden' ? 'panel-error' : 'panel-note'}
          role={model.state === 'error' || model.state === 'forbidden' ? 'alert' : 'status'}
        >
          {model.statusMessage}
        </p>
      )}
      {model.state === 'ready' && (
        <ol className="panel-change-history__list" aria-label="Eventos de alteração">
          {model.events.map((event) => (
            <li key={event.key} className="panel-change-history__event">
              <span className="panel-change-history__change"><GlyphText text={event.change} /></span>
              <span className="panel-change-history__meta">
                <span className="panel-change-history__date">{event.occurredAtLabel}</span>
                <span className="panel-change-history__actor">{event.responsible}</span>
              </span>
              {event.reason && <p className="panel-note">Justificativa: {event.reason}</p>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
