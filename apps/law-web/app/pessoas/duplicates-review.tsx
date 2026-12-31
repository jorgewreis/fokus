'use client';

import type { LawDuplicatePerson, LawPersonDuplicatePair, LawPersonDuplicatePairs } from '@fokus/contracts';
import { Button, EmptyState, LoadingState, PageShell, StateCard } from '@fokus/ui';
import { AnimatePresence } from 'motion/react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { LawApiError, lawSend } from '../../lib/law-api';
import { invalidateLaw, lawQuery } from '../../lib/law-query';
import { shortDate } from '../processes/labels';
import { useLawSession } from '../session-context';
import { PersonDialog } from './person-dialog';
import { calendarDate, documentLabels } from './person-format';
import { duplicateReasonsText, mergeFailures, mergeReasonProblem } from './person-master-model';

const pairKey = (pair: LawPersonDuplicatePair) => pair.people.map((person) => person.id).join(':');

/** Revisão de duplicados da unidade (Jorge, 30/12/2026): pares parecidos, para unificar ou marcar como pessoas diferentes. */
export function DuplicatesReview() {
  const { authorization } = useLawSession();
  const permissions = authorization?.moduleEnabled ? authorization.permissions : [];
  return (
    <PageShell className="tasks processes people">
      <header className="tasks-heading">
        <h1>Contatos duplicados</h1>
        <p>Contatos parecidos no cadastro da unidade. Compare cada par: unifique quando for a mesma pessoa ou marque que são pessoas diferentes.</p>
      </header>
      {permissions.includes('person.merge') ? <Review canManage={permissions.includes('person.manage')} canDelete={permissions.includes('person.delete')} /> : (
        <StateCard title="Sem permissão para revisar duplicados">
          <p>A revisão cabe à chefia e à magistrada.</p>
        </StateCard>
      )}
    </PageShell>
  );
}

function Review({ canManage, canDelete }: { canManage: boolean; canDelete: boolean }) {
  const [dismissed, setDismissed] = useState(false);
  const [opened, setOpened] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const review = useQuery(lawQuery<LawPersonDuplicatePairs>(`/people/duplicates${dismissed ? '?dismissed=true' : ''}`));
  const reload = (message: string) => { setSaved(message); void invalidateLaw('/people'); };

  if (review.isPending) return <LoadingState variant="list" label="Carregando os contatos parecidos…" />;
  if (review.isError) {
    return (
      <StateCard tone="alert" title="Não foi possível carregar os contatos parecidos">
        <p>Nenhuma informação foi alterada. Tente de novo em instantes.</p>
        <Button action="retry" onClick={() => void review.refetch()}>Tentar de novo</Button>
      </StateCard>
    );
  }
  const { pairs, more, dismissed: aside } = review.data;
  return (
    <>
      {saved && <p className="people-saved" role="status">{saved}</p>}
      {pairs.length === 0 && !dismissed && (
        <EmptyState illustration="people" title="Nenhum contato parecido"><p>Os pares aparecem aqui quando dois contatos têm o mesmo nome, ou nome e nascimento ou documento parecidos.</p></EmptyState>
      )}
      <ul className="people-pairs" aria-label={dismissed ? 'Pares marcados como pessoas diferentes' : 'Pares de contatos parecidos'}>
        {pairs.map((pair) => <Pair key={pairKey(pair)} pair={pair} dismissed={dismissed} onOpen={setOpened} onDone={reload} />)}
      </ul>
      {more && <p className="panel-note" role="status">Mostrando os {pairs.length} primeiros pares. Os seguintes aparecem à medida que você resolve estes.</p>}
      {(aside > 0 || dismissed) && (
        <Button action={dismissed ? 'back' : 'open'} onClick={() => setDismissed(!dismissed)}>
          {dismissed ? 'Voltar à revisão' : `Ver ${aside === 1 ? 'o par marcado' : `os ${aside} pares marcados`} como pessoas diferentes`}
        </Button>
      )}
      <AnimatePresence>
        {opened && (
          <PersonDialog key="person-dialog" target={{ mode: 'open', personId: opened }} canManage={canManage} canDelete={canDelete} onCancel={() => setOpened(null)}
            onSaved={(person) => { setOpened(null); reload(`${person.fullName}: cadastro atualizado.`); }}
            onDeleted={(person) => { setOpened(null); reload(`${person.fullName}: pessoa excluída.`); }}
            onNavigate={(target) => { if (target.mode === 'open') setOpened(target.personId); }} />
        )}
      </AnimatePresence>
    </>
  );
}

function Pair({ pair, dismissed, onOpen, onDone }: {
  pair: LawPersonDuplicatePair; dismissed: boolean; onOpen: (personId: string) => void; onDone: (message: string) => void;
}) {
  const [kept, setKept] = useState<LawDuplicatePerson | null>(null);
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const reasonProblem = mergeReasonProblem(reason);
  const other = kept && pair.people.find((person) => person.id !== kept.id)!;

  async function run(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    setProblem(null);
    try {
      await action();
      onDone(message);
    } catch (failure) {
      setProblem((failure instanceof LawApiError ? mergeFailures[failure.code] : undefined) ?? 'Não foi possível concluir. Tente de novo.');
    } finally {
      setBusy(false);
    }
  }
  const merge = () => {
    setTried(true);
    if (!kept || !other || reasonProblem) return;
    void run(() => lawSend('POST', `/people/${encodeURIComponent(kept.id)}/merge`, { absorbedId: other.id, reason: reason.trim() }),
      `${kept.fullName}: contatos unificados. Para desfazer, abra a ficha.`);
  };
  const mark = (action: 'dismiss' | 'restore') => void run(() => lawSend('POST', `/people/duplicates/${action}`, { personIds: pair.people.map((person) => person.id) }),
    action === 'dismiss' ? 'Par marcado como pessoas diferentes.' : 'O par voltou à revisão.');

  return (
    <li className="tasks-panel law-glass">
      <p className="people-master__reason">{duplicateReasonsText(pair.reasons)}</p>
      <div className="people-pair">
        {pair.people.map((person) => (
          <section key={person.id} className="people-form__list-item" aria-label={`${person.fullName}, cadastro de ${shortDate(person.createdAt)}`}>
            <strong>{person.fullName}</strong>
            <dl>
              <div><dt>{person.nature === 'legal' ? 'Fundação' : 'Nascimento'}</dt><dd>{person.birthDate ? calendarDate(person.birthDate) : 'Não informado'}</dd></div>
              <div><dt>Documento</dt><dd>{person.document ? `${documentLabels[person.document.type]} ${person.document.masked}` : 'Não informado'}</dd></div>
              <div><dt>Cidade</dt><dd>{person.city ?? 'Não informada'}</dd></div>
              <div><dt>Processos</dt><dd>{person.processes}</dd></div>
              <div><dt>Cadastro</dt><dd>{shortDate(person.createdAt)}</dd></div>
            </dl>
            <div className="people-form__entry-actions">
              <Button action="open" small onClick={() => onOpen(person.id)}>Abrir ficha</Button>
              {!dismissed && <Button action="advance" small isDisabled={busy} aria-pressed={kept?.id === person.id}
                onClick={() => { setKept(person); setTried(false); setProblem(null); }}>Unificar nesta</Button>}
            </div>
          </section>
        ))}
      </div>
      {kept && other && (
        <div className="people-master__merge" role="group" aria-label={`Unificar em ${kept.fullName}`}>
          <p>O cadastro de {shortDate(other.createdAt)} sairá. Documentos, contatos, vínculos e processos que faltarem passam para o cadastro de {shortDate(kept.createdAt)}. A unificação pode ser desfeita.</p>
          <label>Motivo
            <textarea value={reason} maxLength={500} rows={2} aria-invalid={tried && reasonProblem ? true : undefined}
              placeholder="Por que são a mesma pessoa (por exemplo, o mesmo RG nos autos)" onChange={(event) => setReason(event.target.value)} />
          </label>
          {tried && reasonProblem && <p className="panel-error">{reasonProblem}</p>}
        </div>
      )}
      {problem && <p className="panel-error" role="alert">{problem}</p>}
      <div className="panel-actions">
        {kept ? (
          <>
            <Button action="cancel" onClick={() => setKept(null)} isDisabled={busy}>Cancelar</Button>
            <Button action="confirm" onClick={merge} isDisabled={busy}>Confirmar unificação</Button>
          </>
        ) : dismissed ? <Button action="step" onClick={() => mark('restore')} isDisabled={busy}>Voltar à revisão</Button>
          : <Button action="mark" onClick={() => mark('dismiss')} isDisabled={busy}>Não são a mesma pessoa</Button>}
      </div>
    </li>
  );
}
