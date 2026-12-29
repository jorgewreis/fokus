'use client';

import { LAW_BETA_RATINGS, lawSensitiveText, type LawBetaPeriod, type LawBetaRating } from '@fokus/contracts';
import { Button, Field } from '@fokus/ui';
import { useState, type FormEvent } from 'react';
import { formatCivilDay } from '../../lib/dates';
import { lawSend } from '../../lib/law-api';
import { betaLeft, failureText, RATINGS } from './suggestions-model';

/** Opinião do período beta: um toque já envia, e o comentário, opcional, completa a mesma opinião. */
export function BetaCheckin({ period }: { period: LawBetaPeriod }) {
  // O mesmo identificador vale até a pessoa sair da página: trocar de ideia corrige a opinião, em vez de somar outra.
  const [requestId] = useState(() => crypto.randomUUID());
  const [rating, setRating] = useState<LawBetaRating | null>(null);
  const [comment, setComment] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'commented'>('idle');
  const [problem, setProblem] = useState('');

  async function send(next: LawBetaRating, text: string) {
    setState('sending');
    setProblem('');
    try {
      await lawSend('POST', '/suggestions/beta', { requestId, rating: next, ...(text ? { comment: text } : {}) });
      setRating(next);
      setState(text ? 'commented' : 'sent');
    } catch (error) {
      setProblem(failureText(error));
      setState(rating ? 'sent' : 'idle');
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!rating || !comment.trim()) return;
    const found = lawSensitiveText(comment);
    if (found) setProblem(`O texto traz ${found}. Retire-o antes de enviar.`);
    else void send(rating, comment.trim());
  }

  return (
    <section className="sg-beta" aria-labelledby="sg-beta-title">
      <h2 id="sg-beta-title">O que você está achando do Fokus Law?</h2>
      <p>Sua unidade está no período beta até {formatCivilDay(period.endsOn)} ({betaLeft(period)}).</p>
      <div className="sg-beta__ratings" role="group" aria-labelledby="sg-beta-title">
        {LAW_BETA_RATINGS.map((value) => (
          <button key={value} type="button" data-rating={value} aria-pressed={rating === value} disabled={state === 'sending'} onClick={() => void send(value, comment.trim())}>{RATINGS[value]}</button>
        ))}
      </div>
      <p className="sg-beta__status" role="status">{state === 'commented' ? 'Comentário recebido. Obrigado!' : state === 'sent' ? 'Opinião recebida. Obrigado!' : ''}</p>
      {rating && state !== 'commented' && (
        <form onSubmit={submit}>
          <Field className="sg-field" label="Quer contar mais? (opcional)" hint="Sem nome de parte, número de processo ou CPF.">
            {(control) => <textarea {...control} rows={3} maxLength={1000} value={comment} onChange={(event) => setComment(event.target.value)} />}
          </Field>
          <Button action="confirm" type="submit" isDisabled={!comment.trim()} isLoading={state === 'sending'}>Enviar comentário</Button>
        </form>
      )}
      {problem && <p className="panel-error" role="alert">{problem}</p>}
    </section>
  );
}
