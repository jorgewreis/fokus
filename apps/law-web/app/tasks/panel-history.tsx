'use client';

import type { LawExpedition, LawStageHistoryEntry } from '@fokus/contracts';
import { useEffect, useState } from 'react';
import { LawApiError, lawGet } from '../../lib/law-api';
import {
  panelHistoryModel,
  type PanelHistoryMember,
  type PanelHistoryStage,
  type PanelModelOriginSource,
} from './panel-history-model';
import { GlyphText } from '../stream-icon';

export type { PanelHistoryModel, PanelHistoryEvent } from './panel-history-model';
export { panelHistoryModel } from './panel-history-model';

/** Expedition payload may carry a frontend-first modelOrigin for the detail demo. */
type ExpeditionWithOrigin = LawExpedition & {
  modelOrigin?: PanelModelOriginSource;
};

type HistoryLoad =
  | { path: string; entries: LawStageHistoryEntry[] }
  | { path: string; failed: true; failureCode: string | null };

type OriginLoad = {
  path: string;
  modelOrigin: PanelModelOriginSource;
  denied: boolean;
};

export type PanelHistoryProps = {
  historyPath: string;
  stages: readonly PanelHistoryStage[];
  members: readonly PanelHistoryMember[] | null;
  /** When set, the panel loads the expedition to show the model origin version. */
  expeditionPath?: string | null;
};

export function PanelHistory({ historyPath, stages, members, expeditionPath = null }: PanelHistoryProps) {
  const [history, setHistory] = useState<HistoryLoad | null>(null);
  const [origin, setOrigin] = useState<OriginLoad | null>(null);

  useEffect(() => {
    let active = true;
    lawGet<LawStageHistoryEntry[]>(historyPath).then(
      (result) => { if (active) setHistory({ path: historyPath, entries: result }); },
      (error) => {
        if (!active) return;
        setHistory({
          path: historyPath,
          failed: true,
          failureCode: error instanceof LawApiError ? error.code : null,
        });
      },
    );
    return () => { active = false; };
  }, [historyPath]);

  useEffect(() => {
    if (!expeditionPath) return;
    let active = true;
    lawGet<ExpeditionWithOrigin>(expeditionPath).then(
      (result) => {
        if (!active) return;
        // Real API payloads omit modelOrigin; the E2E demo may inject it.
        setOrigin({
          path: expeditionPath,
          modelOrigin: Object.prototype.hasOwnProperty.call(result, 'modelOrigin')
            ? result.modelOrigin ?? null
            : undefined,
          denied: false,
        });
      },
      (error) => {
        if (!active) return;
        // Keep stage events visible; only hide origin details outside the simulated scope.
        const denied = error instanceof LawApiError
          && (error.code === 'expedition_not_found' || error.code === 'permission_denied' || error.code === 'work_item_not_found');
        setOrigin({ path: expeditionPath, modelOrigin: undefined, denied });
      },
    );
    return () => { active = false; };
  }, [expeditionPath]);

  const historyForPath = history?.path === historyPath ? history : null;
  const failed = Boolean(historyForPath && 'failed' in historyForPath);
  const entries = historyForPath && !('failed' in historyForPath) ? historyForPath.entries : null;
  const failureCode = historyForPath && 'failed' in historyForPath ? historyForPath.failureCode : null;

  const originForPath = expeditionPath && origin?.path === expeditionPath ? origin : null;
  const originLoading = Boolean(expeditionPath) && !originForPath;

  const model = panelHistoryModel({
    entries,
    failed,
    failureCode,
    stages,
    members,
    hasExpedition: Boolean(expeditionPath),
    modelOrigin: originForPath?.modelOrigin,
    originLoading,
    originDenied: originForPath?.denied,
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
