'use client';

import type { LawControlListDetainee } from '@fokus/contracts';
import { LAW_CUSTODY_EVENT_LABELS } from '@fokus/contracts';
import { buttonClassName } from '@fokus/ui';
import { AnimatePresence } from 'motion/react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { formatCivilDay } from '../../../lib/dates';
import { ageOn } from '../../pessoas/person-format';
import { reviewStatus, reviewTaskHref } from './control-lists-model';
import { chargeFacts, custodyName, detainedFor, splitProcesses } from './detainee-model';
import './detainee-cards.css';

// A ficha da pessoa só é baixada quando alguém a abre.
const PersonSheet = dynamic(() => import('./person-sheet').then((module) => module.PersonSheet));

const processHref = (cnj: string, tab?: string) => `/processos/${encodeURIComponent(cnj)}${tab ? `?aba=${tab}` : ''}`;
const Fact = ({ label, children }: { label: string; children: ReactNode }) => <div><dt>{label}</dt><dd>{children}</dd></div>;

/** Um cartão por réu preso (Jorge, 31/12/2026): prisão, crime, fase, pena e revisão. O nome abre a ficha da pessoa. */
export function DetaineeCards({ items, today, alertDays, periodic }: { items: LawControlListDetainee[]; today: string; alertDays: number | null; periodic: boolean }) {
  const [opened, setOpened] = useState<string | null>(null);
  return (
    <>
      <ul className="dt-cards">
        {items.map((item) => <DetaineeCard key={item.personId} item={item} today={today} alertDays={alertDays} periodic={periodic} onOpen={() => setOpened(item.personId)} />)}
      </ul>
      <AnimatePresence>{opened && <PersonSheet key="person" personId={opened} onClose={() => setOpened(null)} />}</AnimatePresence>
    </>
  );
}

function DetaineeCard({ item, today, alertDays, periodic, onOpen }: { item: LawControlListDetainee; today: string; alertDays: number | null; periodic: boolean; onOpen: () => void }) {
  const { held, free } = splitProcesses(item);
  const age = item.birthDate ? ageOn(item.birthDate, today) : null;
  const types = [...new Set([...held.map((process) => process.type!), ...item.external.map((other) => other.type)])];
  const summary = [age === null ? null : `${age} anos`, detainedFor(item.detainedSince, today)].filter(Boolean).join(' · ');
  const review = held.find((process) => process.nextReviewOn !== null && process.nextReviewOn === item.nextReviewOn);
  const status = reviewStatus(item.nextReviewOn, today, alertDays);
  return (
    <li className="dt-card">
      <header>
        <button type="button" className="dt-name" onClick={onOpen}>{item.personName}</button>
        <span className="dt-types">{types.map((type) => <span key={type} className="dt-tag" data-type={type}>{custodyName(type)}</span>)}</span>
      </header>
      {summary && <p className="dt-summary">{summary}</p>}
      {held.map((process) => (
        <dl key={process.cnj}>
          <Fact label="Processo"><Link className="cl-cnj" href={processHref(process.cnj)}>{process.cnj}</Link></Fact>
          <Fact label="Prisão">{process.startType && process.startType !== process.type ? `${custodyName(process.startType)}, ` : held.length > 1 ? `${custodyName(process.type!)}, ` : ''}desde {formatCivilDay(process.startedOn!)}{process.facility ? `, ${process.facility}` : <> · <Link className="dt-missing" href={processHref(process.cnj, 'pessoas')}>informar o local</Link></>}</Fact>
          {process.lastDecision && <Fact label="Decisão">{LAW_CUSTODY_EVENT_LABELS[process.lastDecision.kind]}, em {formatCivilDay(process.lastDecision.on)}</Fact>}
          {process.charges.length === 0
            ? <Fact label="Crime"><Link className="dt-missing" href={processHref(process.cnj, 'imputacoes')}>Não informado, completar na ficha</Link></Fact>
            : process.charges.map((charge, index) => (
              <div className="dt-charge" key={index}>
                <Fact label="Crime"><strong>{charge.title}</strong>{charge.reference && <span>{charge.reference}</span>}</Fact>
                {chargeFacts(charge, today).map((fact) => <Fact key={fact.label} label={fact.label}>{fact.lines.map((line) => <span key={line}>{line}</span>)}</Fact>)}
              </div>
            ))}
        </dl>
      ))}
      {item.external.map((other, index) => (
        <dl key={`externa-${index}`}>
          <Fact label="Outra Vara"><span>{other.court}{other.process ? `, processo ${other.process}` : ''}</span></Fact>
          <Fact label="Prisão">desde {formatCivilDay(other.startedOn)}{other.facility ? `, ${other.facility}` : ''}<span>Conferida em {formatCivilDay(other.checkedOn)}</span></Fact>
        </dl>
      ))}
      {item.restrictedActive && <p className="dt-summary">Há prisão por processo restrito, que seu perfil não abre.</p>}
      {free.length > 0 && <p className="dt-others">Responde solto em {free.map((process) => <Link key={process.cnj} className="cl-cnj" href={processHref(process.cnj)}>{process.cnj}</Link>)}</p>}
      {periodic && (
        <footer data-tone={status.tone}>
          <span>{item.nextReviewOn ? `Revisão em ${status.text}` : 'Sem revisão periódica'}{review?.reviewBy && <small>Sem expediente nesse dia: decidir até {formatCivilDay(review.reviewBy)}</small>}</span>
          {review?.reviewTaskId && <Link className={buttonClassName('step')} href={reviewTaskHref(review.cnj, review.reviewTaskId)}>Abrir tarefa</Link>}
        </footer>
      )}
    </li>
  );
}
