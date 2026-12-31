'use client';

import type { LawControlReviewDecision, LawControlReviewPreview } from '@fokus/contracts';
import { LoadingState } from '@fokus/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { addDays, formatCivilDay } from '../../lib/dates';
import { lawQuery } from '../../lib/law-query';

/** A decisão que cumpre a revisão da lista de controle (Jorge, 27/12/2026). Nada vem escolhido: quem conclui diz o que foi decidido. */
export function useControlReview(spaceId: string, taskId: string) {
  const query = useQuery({ ...lawQuery<{ review: LawControlReviewPreview | null }>(`/workspaces/${encodeURIComponent(spaceId)}/work-items/${encodeURIComponent(taskId)}/control-review`), staleTime: 0 });
  const review = query.data?.review ?? null;
  const [outcome, setOutcome] = useState<LawControlReviewDecision['outcome'] | null>(null);
  const [decidedOn, setDecidedOn] = useState('');
  const [reason, setReason] = useState('');
  // Prorrogar exige decisão posterior à que está valendo; encerrar pode ser no mesmo dia.
  const earliest = review ? (outcome === 'renewed' ? addDays(review.baseOn, 1) : review.baseOn) : '';
  const valid = Boolean(review?.allowed && outcome && decidedOn >= earliest && decidedOn <= review.today && (outcome === 'renewed' || reason));
  const decision: LawControlReviewDecision | undefined = !valid ? undefined : outcome === 'closed' ? { outcome, decidedOn, reason } : { outcome: 'renewed', decidedOn };
  return { review, outcome, decidedOn, reason, earliest, decision, setOutcome, setDecidedOn, setReason, loading: query.isPending, failed: query.isError, ready: query.isSuccess && (!review || valid) };
}

export function ControlReviewChoice({ choice }: { choice: ReturnType<typeof useControlReview> }) {
  const { review, outcome } = choice;
  if (choice.loading) return <LoadingState variant="lines" label="Verificando a revisão…" count={1} />;
  if (choice.failed) return <p className="panel-error" role="alert">Não foi possível verificar a revisão. Feche e tente de novo.</p>;
  if (!review) return null;
  const custody = review.kind === 'custody';
  if (review.restricted) return <p className="panel-error" role="alert">Esta revisão passou para um processo que você não pode abrir. Peça à chefia para registrar a decisão e concluir a tarefa.</p>;
  if (!review.allowed) return <p className="panel-error" role="alert">{custody ? 'Seu perfil não altera a situação prisional.' : 'Seu perfil não consulta pessoas.'} Peça à chefia para registrar a decisão e concluir a tarefa.</p>;
  const options = { renewed: custody ? 'Prisão mantida' : 'Medida prorrogada', closed: custody ? 'Prisão encerrada' : 'Medida encerrada' } as const;
  return (
    <fieldset className="control-entry">
      <legend>Decisão da revisão</legend>
      <p>{review.personName}, processo {review.cnj}. {review.list.name}, contada de {formatCivilDay(review.baseOn)}{review.nextReviewOn ? `, com revisão em ${formatCivilDay(review.nextReviewOn)}` : ''}.</p>
      <div role="radiogroup" aria-label="O que foi decidido" className="control-entry__people">
        {(['renewed', 'closed'] as const).map((code) => <label key={code}><input type="radio" name="review-outcome" checked={outcome === code} onChange={() => choice.setOutcome(code)} /><span>{options[code]}</span></label>)}
      </div>
      {outcome && <label>Data da decisão<input type="date" required min={choice.earliest} max={review.today} value={choice.decidedOn} onChange={(event) => choice.setDecidedOn(event.target.value)} /></label>}
      {outcome === 'renewed' && review.list.reviewDays !== null && <p className="task-muted">A próxima revisão conta {review.list.reviewDays} dias dessa data.</p>}
      {outcome === 'closed' && <label>Motivo<select required value={choice.reason} onChange={(event) => choice.setReason(event.target.value)}><option value="">Escolha o motivo</option>{review.reasons.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}</select></label>}
    </fieldset>
  );
}
