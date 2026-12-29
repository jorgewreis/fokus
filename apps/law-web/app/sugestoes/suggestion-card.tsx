import { LAW_SUGGESTION_KIND_LABELS, LAW_SUGGESTION_MODULE_LABELS, lawSuggestionStatusLabel, type LawSuggestion } from '@fokus/contracts';
import { Icon } from '@fokus/ui';
import { formatCourtDate } from '../../lib/dates';
import { isClosed, statusTone, stepOf, STEPS, votesText } from './suggestions-model';

/** Uma sugestão: o que é, em que pé está, a resposta da equipe e quem mais precisa. */
export function SuggestionCard({ item, busy, onVote }: { item: LawSuggestion; busy: boolean; onVote: () => void }) {
  const step = stepOf(item.status);
  const status = lawSuggestionStatusLabel(item.status, item.kind);
  return (
    <li className="sg-card">
      <div className="sg-card__top">
        <div className="sg-card__meta">
          <span className="sg-card__kind" data-kind={item.kind}>{LAW_SUGGESTION_KIND_LABELS[item.kind]}</span>
          <span>{LAW_SUGGESTION_MODULE_LABELS[item.module]}</span>
          <span>{item.code}</span>
          {item.mine && !item.published && item.status !== 'repetida' && <span>Só você vê</span>}
        </div>
        <strong className="sg-status" data-tone={statusTone(item.status)}>{status}</strong>
      </div>
      <h2>{item.title}</h2>
      <p className="sg-card__text">{item.text}</p>
      {item.original && <details className="sg-card__original"><summary>Ver o que você escreveu</summary><p><strong>{item.original.title}</strong></p><p>{item.original.text}</p></details>}
      {item.mergedInto && <p className="sg-card__reply">Já existia um pedido igual. O seu conta na {item.mergedInto}.</p>}
      {item.reply && <p className="sg-card__reply"><strong>{item.status === 'rejeitada' ? 'Por que não' : 'Resposta da equipe'}</strong>{item.reply}</p>}
      {step > 0 && (
        <ol className="sg-steps" aria-label={`Etapa ${step} de ${STEPS.length}: ${status}`}>
          {STEPS.map((name, index) => <li key={name} data-done={index < step || undefined} />)}
        </ol>
      )}
      <div className="sg-card__foot">
        <span>{isClosed(item.status) ? status : 'Atualizada'} em {formatCourtDate(item.statusAt)}</span>
        {item.published && (item.mine || isClosed(item.status) ? <span>{votesText(item)}</span> : (
          <button type="button" className="sg-vote" aria-pressed={item.wanted} disabled={busy} onClick={onVote}>
            <Icon name="thumbs-up" size={16} />{item.wanted ? 'Você também precisa' : 'Também preciso'}<b aria-label={votesText(item)}>{item.votes}</b>
          </button>
        ))}
      </div>
    </li>
  );
}
