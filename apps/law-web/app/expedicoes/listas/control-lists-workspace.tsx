'use client';

import type { LawControlList, LawControlListDetainee, LawControlListPage, LawControlListRecord } from '@fokus/contracts';
import { LAW_CUSTODY_TYPE_LABELS } from '@fokus/contracts';
import { Button, EmptyState, LoadingState, PageShell, StateCard, buttonClassName } from '@fokus/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AnimatePresence } from 'motion/react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { formatCivilDay } from '../../../lib/dates';
import { invalidateLaw, lawQuery } from '../../../lib/law-query';
import { useDebouncedValue } from '../../../lib/use-debounced-value';
import { useLawSession } from '../../session-context';
import { fieldText, recordsAreClosed, reviewStatus, reviewTaskHref } from './control-lists-model';
import { RecordDialog, type RecordDialogTarget } from './record-dialog';
import '../../tasks/tasks.css';
import './control-lists.css';

const SETTINGS = '/expedicoes/configuracao/listas';
const ReportsPanel = dynamic(() => import('./reports-panel').then((module) => module.ReportsPanel), { loading: () => <LoadingState variant="lines" count={4} label="Carregando as relações…" /> });

/** Listas de controle da unidade (Jorge, 26/12/2026): o que continua depois que a expedição termina. */
export function ControlListsWorkspace() {
  const { authorization } = useLawSession();
  const can = (permission: string) => Boolean(authorization?.moduleEnabled && (authorization.permissions as readonly string[]).includes(permission));
  const allowed = ['work.read', 'process.read', 'person.read'].every(can);
  return (
    <PageShell className="tasks control-lists">
      <header className="tasks-heading cl-heading">
        <div>
          <h1>Listas de controle</h1>
          <p>Pessoas e medidas que a unidade acompanha depois que a expedição termina.</p>
        </div>
      </header>
      {allowed ? <Lists canEdit={can('work.update')} canConfigure={can('work.catalog.manage')} canReport={can('work.control_report.approve')} canReveal={can('person.document.reveal')} /> : (
        <StateCard title="Sem permissão para ver as listas"><p>As listas mostram pessoas e processos. Seu perfil precisa consultar tarefas, processos e contatos. Fale com a chefia.</p></StateCard>
      )}
    </PageShell>
  );
}

function Lists({ canEdit, canConfigure, canReport, canReveal }: { canEdit: boolean; canConfigure: boolean; canReport: boolean; canReveal: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const wanted = params.get('lista');
  const query = useQuery(lawQuery<{ lists: LawControlList[] }>('/control-lists'));
  if (!query.data) {
    return query.isError ? (
      <StateCard tone="alert" title="Não foi possível carregar as listas"><p>Nenhuma informação foi alterada. Tente de novo em instantes.</p><Button action="retry" onClick={() => void query.refetch()}>Tentar de novo</Button></StateCard>
    ) : <LoadingState variant="list" label="Carregando as listas de controle…" />;
  }
  const { lists } = query.data;
  const current = lists.find((list) => list.id === wanted) ?? lists[0];
  if (!current) {
    return (
      <EmptyState title="Nenhuma lista de controle" action={canConfigure ? <Link className={buttonClassName('create')} href={SETTINGS}>Criar lista</Link> : undefined}>
        <p>{canConfigure ? 'Comece por um modelo pronto, como Réus presos, ou crie a sua.' : 'A chefia cria as listas em Expedições, Listas.'}</p>
      </EmptyState>
    );
  }
  const go = (listId: string, reports = false) => router.replace(`${pathname}?lista=${encodeURIComponent(listId)}${reports ? '&visao=relacoes' : ''}`, { scroll: false });
  const reportable = canReport && current.source === 'manual';
  const reports = reportable && params.get('visao') === 'relacoes';
  return (
    <>
      <div className="cl-tabs" role="group" aria-label="Listas da unidade">
        {lists.map((list) => (
          <button key={list.id} type="button" aria-pressed={list.id === current.id} onClick={() => go(list.id)}>
            {list.name} <span>{list.counts.active}</span>{list.counts.overdue > 0 && <span className="cl-overdue">{list.counts.overdue} {list.counts.overdue === 1 ? 'vencida' : 'vencidas'}</span>}
          </button>
        ))}
      </div>
      {reportable && (
        <div className="cl-filters cl-views" role="group" aria-label={`Visão de ${current.name}`}>
          <button type="button" aria-pressed={!reports} onClick={() => go(current.id)}>Registros</button>
          <button type="button" aria-pressed={reports} onClick={() => go(current.id, true)}>Relações em PDF</button>
        </div>
      )}
      {reports ? <ReportsPanel key={current.id} list={current} canReveal={canReveal} settings={canConfigure ? SETTINGS : null} /> : <ListContent key={current.id} list={current} canEdit={canEdit} />}
    </>
  );
}

type Review = '' | 'overdue' | 'upcoming';

function ListContent({ list, canEdit }: { list: LawControlList; canEdit: boolean }) {
  const custody = list.source === 'custody';
  const [text, setText] = useState('');
  const [review, setReview] = useState<Review>('');
  const [closed, setClosed] = useState(false);
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState<RecordDialogTarget | null>(null);
  const [notice, setNotice] = useState('');
  const term = useDebouncedValue(text.trim(), 250);
  const search = new URLSearchParams({ ...(term ? { q: term } : {}), ...(review && !closed ? { review } : {}), ...(closed ? { status: 'closed' } : {}), ...(page > 1 ? { page: String(page) } : {}) }).toString();
  const path = `/control-lists/${encodeURIComponent(list.id)}/${custody ? 'detainees' : 'records'}${search ? `?${search}` : ''}`;
  const query = useQuery({ ...lawQuery<LawControlListPage<LawControlListDetainee | LawControlListRecord>>(path), placeholderData: keepPreviousData });
  const data = query.data;
  const counts = data?.list.counts ?? list.counts;
  const filtering = Boolean(term || review || closed);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const filter = (next: () => void) => { next(); setPage(1); };
  const done = (message: string) => { setTarget(null); setNotice(message); void invalidateLaw('/control-lists'); };

  return (
    <section className="tasks-panel cl-panel law-glass" aria-label={list.name}>
      <div className="cl-summary">
        <p>{list.description ?? (custody ? 'Uma linha por pessoa, com a situação em cada processo.' : 'Um registro por pessoa e processo.')}</p>
        {list.reviewDays !== null && <p>Revisão a cada {list.reviewDays} dias{custody ? ', na prisão preventiva' : ''}. {list.reviewSector ? `O setor ${list.reviewSector.name} recebe a tarefa de revisão.` : 'Nenhum setor recebe a revisão: a lista só destaca o que vence.'}</p>}
      </div>
      <div className="cl-toolbar">
        <input type="search" aria-label="Buscar por nome ou processo" placeholder="Nome ou processo" value={text} onChange={(event) => filter(() => setText(event.target.value))} />
        <div className="cl-filters" role="group" aria-label="Mostrar">
          <button type="button" aria-pressed={!review && !closed} onClick={() => filter(() => { setReview(''); setClosed(false); })}>Ativos <span>{counts.active}</span></button>
          {list.reviewDays !== null && <>
            <button type="button" aria-pressed={review === 'overdue' && !closed} onClick={() => filter(() => { setReview('overdue'); setClosed(false); })}>Revisão vencida <span>{counts.overdue}</span></button>
            <button type="button" aria-pressed={review === 'upcoming' && !closed} onClick={() => filter(() => { setReview('upcoming'); setClosed(false); })}>A vencer <span>{counts.upcoming}</span></button>
          </>}
          {!custody && <button type="button" aria-pressed={closed} onClick={() => filter(() => setClosed(true))}>Encerrados</button>}
        </div>
        {canEdit && !custody && <Button action="create" onClick={() => { setNotice(''); setTarget({ mode: 'include' }); }}>Incluir registro</Button>}
      </div>
      {notice && <p className="cl-notice" role="status">{notice}</p>}
      {!data ? (query.isError ? (
        <StateCard tone="alert" title="Não foi possível carregar a lista"><p>Nenhuma informação foi alterada.</p><Button action="retry" onClick={() => void query.refetch()}>Tentar de novo</Button></StateCard>
      ) : <LoadingState variant="lines" count={5} label="Carregando a lista…" />) : data.items.length === 0 ? (
        <EmptyState illustration={filtering ? 'search' : 'cards'} title={filtering ? 'Nada com este filtro' : custody ? 'Nenhum réu preso' : 'Nenhum registro ativo'}>
          <p>{filtering ? 'Mude o filtro ou a busca.' : custody ? 'O réu entra aqui quando a prisão é registrada na ficha do processo, na aba Pessoas.' : 'Inclua a primeira pessoa pelo número do processo.'}</p>
        </EmptyState>
      ) : custody ? <Detainees items={data.items as LawControlListDetainee[]} today={data.today} alertDays={list.alertDays} />
        : <Records list={data.list} items={data.items as LawControlListRecord[]} today={data.today} closed={recordsAreClosed(data.items as LawControlListRecord[])} onOpen={(record) => { setNotice(''); setTarget({ mode: 'open', record }); }} />}
      {data && data.total > 0 && (
        <footer className="tasks-footer">
          <span role="status">{data.total} {data.total === 1 ? 'registro' : 'registros'}</span>
          {pages > 1 && <nav aria-label="Paginação">
            <Button action="step" isDisabled={data.page <= 1} onClick={() => setPage(data.page - 1)}>Anterior</Button>
            <span>Página {data.page} de {pages}</span>
            <Button action="step" isDisabled={data.page >= pages} onClick={() => setPage(data.page + 1)}>Próxima</Button>
          </nav>}
        </footer>
      )}
      <AnimatePresence>
        {target && <RecordDialog key="record" list={data?.list ?? list} target={target} canEdit={canEdit} onClose={() => setTarget(null)} onDone={done} />}
      </AnimatePresence>
    </section>
  );
}

const ReviewDate = ({ next, by, today, alertDays }: { next: string | null; by?: string | null; today: string; alertDays: number | null }) => {
  const status = reviewStatus(next, today, alertDays);
  return <><span className="cl-review" data-tone={status.tone}>{status.text}</span>{by && <span className="cl-detail">Sem expediente nesse dia: decidir até {formatCivilDay(by)}</span>}</>;
};
const ReviewTask = ({ cnj, taskId }: { cnj: string; taskId?: string | null }) => (taskId ? <Link className="cl-task" href={reviewTaskHref(cnj, taskId)}>Abrir tarefa de revisão</Link> : null);
const ProcessLink = ({ cnj }: { cnj: string }) => <Link className="cl-cnj" href={`/processos/${encodeURIComponent(cnj)}`}>{cnj}</Link>;

function Detainees({ items, today, alertDays }: { items: LawControlListDetainee[]; today: string; alertDays: number | null }) {
  return (
    <table className="cl-table">
      <thead><tr><th scope="col">Réu</th><th scope="col">Situação em cada processo</th><th scope="col">Próxima revisão</th></tr></thead>
      <tbody>
        {items.map((item) => (
          <tr key={item.personId}>
            <th scope="row">{item.personName}</th>
            <td>
              <ul className="cl-custodies">
                {item.processes.map((process) => (
                  <li key={process.cnj}>
                    <ProcessLink cnj={process.cnj} /> <span className="cl-tag" data-detained={process.situation === 'detained' || undefined}>{process.situation === 'detained' ? 'Preso' : 'Solto'}</span>
                    {process.type && <span className="cl-detail">{LAW_CUSTODY_TYPE_LABELS[process.type]} desde {formatCivilDay(process.startedOn!)}{process.facility ? `, ${process.facility}` : ''}</span>}
                    <ReviewTask cnj={process.cnj} taskId={process.reviewTaskId} />
                  </li>
                ))}
                {item.external.map((other, index) => (
                  <li key={`externa-${index}`}><span className="cl-tag" data-detained>Preso por outra Vara</span> <span className="cl-detail">{other.court}{other.process ? `, processo ${other.process}` : ''}. Conferida em {formatCivilDay(other.checkedOn)}</span></li>
                ))}
                {item.restrictedActive && <li><span className="cl-tag" data-detained>Preso por processo restrito</span></li>}
              </ul>
            </td>
            <td data-label="Próxima revisão"><ReviewDate next={item.nextReviewOn} by={item.processes.find((process) => process.nextReviewOn === item.nextReviewOn)?.reviewBy} today={today} alertDays={alertDays} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Records({ list, items, today, closed, onOpen }: { list: LawControlList; items: LawControlListRecord[]; today: string; closed: boolean; onOpen: (record: LawControlListRecord) => void }) {
  const review = list.reviewDays !== null || items.some((item) => item.nextReviewOn);
  return (
    <div className="cl-scroll" tabIndex={0} role="region" aria-label={`Registros de ${list.name}`}>
      <table className="cl-table">
        <thead><tr><th scope="col">Pessoa</th><th scope="col">Processo</th><th scope="col">Data-base</th>{closed ? <><th scope="col">Encerramento</th><th scope="col">Motivo</th></> : review && <th scope="col">Próxima revisão</th>}
          {list.fields.map((field) => <th key={field.id} scope="col">{field.label}</th>)}</tr></thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id}>
              <th scope="row"><button type="button" className="cl-open" onClick={() => onOpen(item)}>{item.personName}</button></th>
              <td><ProcessLink cnj={item.cnj} /></td>
              <td data-label="Data-base">{formatCivilDay(item.baseOn)}</td>
              {closed ? <><td data-label="Encerramento">{formatCivilDay(item.closedOn!)}</td><td data-label="Motivo">{item.closeReason}</td></>
                : review && <td data-label="Próxima revisão"><ReviewDate next={item.nextReviewOn} by={item.reviewBy} today={today} alertDays={list.alertDays} /><ReviewTask cnj={item.cnj} taskId={item.reviewTaskId} /></td>}
              {list.fields.map((field) => { const value = fieldText(field, item.values[field.id]); return <td key={field.id} data-label={field.label} data-empty={value === null || undefined}>{value ?? '—'}</td>; })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
