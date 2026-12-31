import type { LawExpeditionStep } from '@fokus/contracts';
import type { CSSProperties } from 'react';
import { stepLabel, stepMarks, stepTasks } from './expedition-step-model';
import './expedition-step.css';

/** Em que etapa a expedição está: a trilha, o número e a tarefa da vez. */
export function ExpeditionStep({ step }: { step: LawExpeditionStep | null }) {
  if (!step) return <span className="expedition-step expedition-step--done">Todas as etapas concluídas</span>;
  const marks = stepMarks(step);
  return (
    <span className="expedition-step">
      <span className="expedition-step__track" aria-hidden="true">
        {marks ? marks.map((mark, index) => <i key={index} className={`is-${mark}`} />)
          : <i className="is-share" style={{ '--share': `${((step.position - 1) / step.total) * 100}%` } as CSSProperties} />}
      </span>
      <span className="expedition-step__text"><b>{stepLabel(step)}</b> <span className="expedition-step__task">{stepTasks(step)}</span></span>
    </span>
  );
}
