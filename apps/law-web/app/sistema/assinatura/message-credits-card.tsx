'use client';

import type { LawMessageCredits } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { lawQuery } from '../../../lib/law-query';
import { format } from './subscription-view';

const SHOWN = 8;
const amount = (value: number) => value.toLocaleString('pt-BR');
const messages = (value: number) => (value === 1 ? '1 mensagem enviada' : `${amount(value)} mensagens enviadas`);

const labels: Record<Exclude<LawMessageCredits['entries'][number]['kind'], 'use'>, string> = {
  courtesy: 'Cortesia do Fokus', top_up: 'Recarga avulsa', monthly: 'Pacote mensal', expired: 'Créditos vencidos', refund: 'Compra devolvida',
};
const outgoing = (kind: LawMessageCredits['entries'][number]['kind']) => kind === 'use' || kind === 'expired' || kind === 'refund';

/** Créditos pré-pagos do WhatsApp (Jorge, 01/01/2027). Aparece para a unidade que já recebeu algum ou quando o envio está ligado. A compra é no portal. */
export function MessageCreditsCard({ portalUrl }: { portalUrl: string | null }) {
  const [all, setAll] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const { data } = useQuery({ ...lawQuery<LawMessageCredits>('/unit/message-credits'), staleTime: 0 });
  // Falha de leitura ou API anterior a esta versão: a assinatura continua completa sem o cartão.
  if (!data || (data.granted === 0 && !data.sending)) return null;
  return (
    <section className="perm-card un-card" aria-labelledby="as-credits-title">
      <div className="un-head">
        <h2 id="as-credits-title">Créditos do WhatsApp</h2>
        {data.sending && portalUrl && <a className="fs-btn act-open" href={`${portalUrl}/assinatura#creditos`} target="_blank" rel="noreferrer">Comprar no portal</a>}
      </div>
      <dl className="un-list">
        <div><dt>Saldo</dt><dd>{data.balance === 1 ? '1 crédito' : `${amount(data.balance)} créditos`}</dd></div>
        {data.nextExpiry && <div><dt>Próximo vencimento</dt><dd>{data.nextExpiry.amount === 1 ? '1 crédito' : `${amount(data.nextExpiry.amount)} créditos`} em {format(data.nextExpiry.day)}</dd></div>}
        <div><dt>Usados em 30 dias</dt><dd>{amount(data.usedLast30Days)}</dd></div>
      </dl>
      <p className="un-sub">{!data.sending ? 'Cada crédito vale uma mensagem. O envio pelo WhatsApp ainda não está ligado: o saldo fica guardado.'
        : data.balance === 0 ? 'Sem saldo, os avisos continuam no sino e no e-mail.' : 'Cada crédito vale uma mensagem. Mensagem recusada no envio devolve o crédito.'}</p>
      <h3 id="as-credits-entries">Extrato dos últimos 90 dias</h3>
      {data.entries.length === 0 ? <p className="un-empty">Nenhum movimento no período.</p> : (
        <ul ref={list} tabIndex={-1} className="un-policies" aria-labelledby="as-credits-entries">
          {(all ? data.entries : data.entries.slice(0, SHOWN)).map((entry, index) => (
            <li key={`${index}-${entry.day}-${entry.kind}`}>
              <div><strong>{entry.kind === 'use' ? messages(entry.amount) : labels[entry.kind]}</strong><p>{format(entry.day)}</p></div>
              <span>{outgoing(entry.kind) ? `−${amount(entry.amount)}` : `+${amount(entry.amount)}`}</span>
            </li>
          ))}
        </ul>
      )}
      {!all && data.entries.length > SHOWN && <button className="fs-btn act-step" type="button" onClick={() => { setAll(true); list.current?.focus(); }}>Mostrar todo o extrato</button>}
    </section>
  );
}
