'use client';

import type { StageProgressModel, StageProgressStep } from './stage-progress-model';
import './stage-progress.css';

export type { StageProgressModel, StageProgressStep } from './stage-progress-model';
export { stageProgressModel } from './stage-progress-model';

/** Sequential stages for the task detail: text status, block reason and keyboard focus. */
export function StageProgress({ model }: { model: StageProgressModel }) {
  return (
    <section className="panel-stage-progress" aria-label="Progresso das etapas">
      <h3>Progresso das etapas</h3>
      <p className="panel-stage-progress__summary" role="status">{model.summary}</p>
      <div className="panel-stage-progress__meter">
        <progress value={model.percent} max={100} aria-label={`Progresso ${model.progressLabel}`}>
          {model.progressLabel}
        </progress>
        <span className="panel-note">{model.progressLabel}</span>
      </div>
      <ol className="panel-stage-progress__list">
        {model.steps.map((step) => (
          <StageStep key={step.code} step={step} />
        ))}
      </ol>
    </section>
  );
}

function StageStep({ step }: { step: StageProgressStep }) {
  return (
    <li
      className={`panel-stage-progress__step is-${step.kind}`}
      tabIndex={0}
      aria-label={step.accessibleName}
      data-kind={step.kind}
    >
      <span className="panel-stage-progress__name">{step.name}</span>
      <span className="panel-stage-progress__status">{step.statusLabel}</span>
      {step.blockReason && (
        <span className="panel-stage-progress__reason">{step.blockReason}</span>
      )}
    </li>
  );
}
