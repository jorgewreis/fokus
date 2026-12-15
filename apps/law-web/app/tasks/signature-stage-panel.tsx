'use client';

import type { SignatureStageModel } from './signature-stage-model';
import './signature-stage-panel.css';

/** Situação, próximo passo e histórico sintético da etapa de assinatura. */
export function SignatureStagePanel({
  model,
  title = 'Situação da assinatura',
}: {
  model: SignatureStageModel;
  title?: string;
}) {
  return (
    <section className="signature-stage" aria-label={title}>
      <h3 className="signature-stage__title">{title}</h3>
      <p className="signature-stage__status" data-outcome={model.outcome} role="status">
        Situação: <strong>{model.statusLabel}</strong>
      </p>
      {model.blockReason && (
        <p className="signature-stage__blocked" role="status">{model.blockReason}</p>
      )}
      <p className="signature-stage__next" role="status">
        <span className="signature-stage__label">Próximo passo</span>
        {model.nextStep}
      </p>
      <ol className="signature-stage__history" aria-label="Histórico sintético da assinatura">
        {model.history.map((event) => (
          <li key={event.key}>
            <span className="signature-stage__when">{event.atLabel}</span>
            <span>{event.label}</span>
          </li>
        ))}
      </ol>
      <p className="panel-note signature-stage__disclaimer">{model.disclaimer}</p>
    </section>
  );
}
