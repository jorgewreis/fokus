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
  const [entries, setEntries] = useState<LawStageHistoryEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [failureCode, setFailureCode] = useState<string | null>(null);
  const [modelOrigin, setModelOrigin] = useState<PanelModelOriginSource>(undefined);
  const [originLoading, setOriginLoading] = useState(Boolean(expeditionPath));
  const [originDenied, setOriginDenied] = useState(false);

  useEffect(() => {
    let active = true;
    setEntries(null);
    setFailed(false);
    setFailureCode(null);
    lawGet<LawStageHistoryEntry[]>(historyPath).then(
      (result) => { if (active) setEntries(result); },
      (error) => {
        if (!active) return;
        setFailed(true);
        setFailureCode(error instanceof LawApiError ? error.code : null);
      },
    );
    return () => { active = false; };
  }, [historyPath]);

  useEffect(() => {
    let active = true;
    if (!expeditionPath) {
      setModelOrigin(undefined);
      setOriginLoading(false);
      setOriginDenied(false);
      return;
    }
    setOriginLoading(true);
    setOriginDenied(false);
    setModelOrigin(undefined);
    lawGet<ExpeditionWithOrigin>(expeditionPath).then(
      (result) => {
        if (!active) return;
        // Real API payloads omit modelOrigin; the E2E demo may inject it.
        setModelOrigin(Object.prototype.hasOwnProperty.call(result, 'modelOrigin')
          ? result.modelOrigin ?? null
          : undefined);
        setOriginLoading(false);
      },
      (error) => {
        if (!active) return;
        setOriginLoading(false);
        // Keep stage events visible; only hide origin details outside the simulated scope.
        if (error instanceof LawApiError
          && (error.code === 'expedition_not_found' || error.code === 'permission_denied' || error.code === 'work_item_not_found')) {
          setOriginDenied(true);
          setModelOrigin(undefined);
          return;
        }
        setModelOrigin(undefined);
      },
    );
    return () => { active = false; };
  }, [expeditionPath]);

  const model = panelHistoryModel({
    entries,
    failed,
    failureCode,
    stages,
    members,
    hasExpedition: Boolean(expeditionPath),
    modelOrigin,
    originLoading,
    originDenied,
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
              <span className="panel-change-history__change">{event.change}</span>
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
