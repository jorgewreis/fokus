'use client';

import { ConfidentialityBadge } from '@fokus/ui';
import type { DetailHeaderModel } from './detail-header-model';
import './detail-header.css';

export type { DetailHeaderModel, DetailPrimaryAction } from './detail-header-model';
export { detailHeaderModel, primaryActionLabels } from './detail-header-model';

/** Hierarchy for process identity, type, situation and secrecy in the task detail. */
export function DetailHeader({ model, processClass }: {
  model: DetailHeaderModel;
  /** Synthetic class name from the process lookup, when available. */
  processClass?: string | null;
}) {
  return (
    <section className="panel-detail-header" aria-label="Contexto do processo">
      <p className="panel-detail-header__eyebrow">Processo</p>
      <p className="panel-detail-header__cnj">
        <span className="panel-detail-header__cnj-number">{model.cnj}</span>
        {model.confidentialityLevel > 0 && (
          <ConfidentialityBadge level={model.confidentialityLevel} compact />
        )}
      </p>
      <p className="panel-detail-header__facts">
        {processClass ? <><span>{processClass}</span><span aria-hidden="true"> · </span></> : null}
        <span>{model.typeName}</span>
        <span aria-hidden="true"> · </span>
        <span>Situação: {model.situation}</span>
      </p>
      <p className="panel-note">
        {model.assigneeLine} · Prioridade {model.priorityLabel.toLowerCase()}
      </p>
    </section>
  );
}
