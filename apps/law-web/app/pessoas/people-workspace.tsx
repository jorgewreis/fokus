'use client';

import { AnimatePresence } from 'motion/react';
import { isLawPeopleListPage, type LawPeopleSummary, type LawPerson, type LawPersonDetail, type LawPersonNature } from '@fokus/contracts';
import { EmptyState, LoadingState, PageShell } from '@fokus/ui';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { lawGet } from '../../lib/law-api';
import Button from '../action-button';
import { shortDate } from '../processes/labels';
import { useLawSession } from '../session-context';
import { PersonDialog, type PersonDialogTarget } from './person-dialog';
import { natureText } from './person-form-model';
import { ageOn, calendarDate } from './person-format';

type View = { status: 'loading' } | { status: 'failed' }
  | { status: 'ready'; people: LawPerson[]; nextCursor: string | null; loadingMore: boolean };

/** Contatos (REI-701): pessoas físicas e jurídicas da unidade, com busca, filtro por natureza, ficha e cadastro. */
export function PeopleWorkspace() {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('person.read'));
  const canManage = Boolean(allowed && authorization?.permissions.includes('person.manage'));
  // Exclusão (REI-746): permissão person.delete, por padrão da magistrada e da chefia; a API confere de novo.
  const canDelete = Boolean(canManage && authorization?.permissions.includes('person.delete'));
  return (
    <PageShell className="tasks processes people">
      <header className="tasks-heading">
        <h1>Contatos</h1>
        <p>Pessoas físicas e jurídicas cadastradas na unidade. O papel de cada uma (réu, vítima, testemunha…) é definido no vínculo com o processo.</p>
      </header>
      {allowed ? <People canManage={canManage} canDelete={canDelete} /> : (
        <section className="route-state fs-card" role="status">
          <h2>Sem permissão para ver as pessoas</h2>
          <p>Seu perfil não permite consultar o contatos. Fale com a chefia.</p>
        </section>
      )}
    </PageShell>
  );
}

function People({ canManage, canDelete }: { canManage: boolean; canDelete: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [query, setQuery] = useState('');
  const [nature, setNature] = useState<LawPersonNature | ''>('');
  const [view, setView] = useState<View>({ status: 'loading' });
  const [summary, setSummary] = useState<LawPeopleSummary | null>(null);
  const [reloads, setReloads] = useState(0);
  const [target, setTarget] = useState<PersonDialogTarget | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  // "Nova pessoa" no menu lateral abre o cadastro (?nova=pessoa).
  const wantsNew = params.get('nova') === 'pessoa';
  const shown: PersonDialogTarget | null = target ?? (wantsNew && canManage ? { mode: 'create' } : null);

  const listPath = (cursor: string | null) => {
    // Sem `limit`: a página padrão da API (200) é a que a tela quer; o cursor pede a seguinte com os mesmos filtros.
    const search = new URLSearchParams();
    if (query.trim()) search.set('q', query.trim());
    if (nature) search.set('nature', nature);
    if (cursor) search.set('cursor', cursor);
    return `/people?${search.toString()}`;
  };

  useEffect(() => {
    let live = true;
    const path = listPath(null);
    // A busca roda no servidor, sobre todo o cadastro, e espera a digitação parar.
    const timer = window.setTimeout(() => {
      lawGet(path, isLawPeopleListPage)
        .then((result) => { if (live) setView({ status: 'ready', people: result.people, nextCursor: result.nextCursor, loadingMore: false }); })
        .catch(() => { if (live) setView({ status: 'failed' }); });
    }, query ? 250 : 0);
    return () => { live = false; window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- listPath só depende de query e nature, já listados.
  }, [query, nature, reloads]);

  // Próxima página, acrescentada à lista já mostrada; os filtros são os mesmos da primeira página.
  function loadMore(cursor: string) {
    setView((current) => (current.status === 'ready' ? { ...current, loadingMore: true } : current));
    lawGet(listPath(cursor), isLawPeopleListPage)
      .then((result) => setView((current) => (current.status === 'ready'
        ? { status: 'ready', people: [...current.people, ...result.people], nextCursor: result.nextCursor, loadingMore: false }
        : current)))
      .catch(() => setView((current) => (current.status === 'ready' ? { ...current, loadingMore: false } : current)));
  }

  useEffect(() => {
    let live = true;
    lawGet<LawPeopleSummary>('/people/summary')
      .then((result) => { if (live) setSummary(result); })
      .catch(() => { if (live) setSummary(null); });
    return () => { live = false; };
  }, [reloads]);

  function close() {
    setTarget(null);
    if (wantsNew) router.replace(pathname);
  }

  function done(person: LawPersonDetail, created: boolean) {
    setSaved(`${person.fullName}: ${created ? 'cadastro feito' : 'cadastro atualizado'}.`);
    close();
    setReloads((current) => current + 1);
  }

  function deleted(person: LawPersonDetail) {
    setSaved(`${person.fullName}: pessoa excluída.`);
    close();
    setReloads((current) => current + 1);
  }

  const today = new Date().toISOString().slice(0, 10);
  const filtering = Boolean(query.trim() || nature);
  return (
    <>
      {saved && <p className="people-saved" role="status">{saved}</p>}
      <section className="tasks-panel processes-panel" aria-label="Lista de pessoas">
        <div className="processes-toolbar">
          <div className="people-toolbar__search">
            <input type="search" placeholder="Buscar por nome" aria-label="Buscar por nome" value={query}
              onChange={(event) => setQuery(event.target.value)} />
            <select aria-label="Natureza" value={nature} onChange={(event) => setNature(event.target.value as LawPersonNature | '')}>
              <option value="">Físicas e jurídicas</option>
              <option value="natural">Pessoas físicas</option>
              <option value="legal">Pessoas jurídicas</option>
            </select>
            {summary && <span className="panel-note">{summary.total.toLocaleString('pt-BR')} {summary.total === 1 ? 'pessoa' : 'pessoas'} na unidade</span>}
          </div>
          {canManage && (
            <div className="processes-actions-group">
              <Button appearance="primary" onClick={() => setTarget({ mode: 'create' })}>Cadastrar pessoa</Button>
            </div>
          )}
        </div>
        {view.status === 'loading' && <LoadingState variant="list" label="Carregando as pessoas…" />}
        {view.status === 'failed' && (
          <section className="route-state fs-card" role="alert">
            <h2>Não foi possível carregar as pessoas</h2>
            <p>Nenhuma informação foi alterada. Tente de novo em instantes.</p>
            <Button onClick={() => { setView({ status: 'loading' }); setReloads((current) => current + 1); }}>Tentar de novo</Button>
          </section>
        )}
        {view.status === 'ready' && view.people.length === 0 && (
          <EmptyState illustration={filtering ? 'search' : 'people'} title={filtering ? 'Nenhuma pessoa encontrada' : 'Nenhuma pessoa cadastrada'}
            action={filtering ? <Button onClick={() => { setQuery(''); setNature(''); }}>Limpar filtros</Button> : undefined}>
            <p>{filtering
              ? 'Confira a grafia do nome ou mude o filtro de natureza.'
              : 'Cadastre as pessoas com documentos, endereços e contatos para vinculá-las depois aos processos.'}</p>
          </EmptyState>
        )}
        {view.status === 'ready' && view.people.length > 0 && (
          <div className="task-table-scroll">
            <table className="task-table people-table">
              <thead><tr>
                <th>Nome</th>
                <th>Natureza</th>
                <th>Nascimento ou constituição</th>
                <th>Naturalidade</th>
                <th>Cadastro</th>
                <th>Última alteração</th>
              </tr></thead>
              <tbody>
                {view.people.map((person) => (
                  <tr key={person.id}>
                    <td className="people-name">
                      <button type="button" className="processes-row" onClick={() => setTarget({ mode: 'open', personId: person.id })}>{person.fullName}</button>
                      {person.tradeName && <span className="people-trade-name">{person.tradeName}</span>}
                    </td>
                    <td>{natureText[person.nature].label}</td>
                    <td className="processes-date">{!person.birthDate ? '—' : person.nature === 'legal'
                      ? calendarDate(person.birthDate)
                      : `${calendarDate(person.birthDate)} · ${ageOn(person.birthDate, today)} anos`}</td>
                    <td>{person.birthplace ?? '—'}</td>
                    <td className="processes-date">{shortDate(person.createdAt)}</td>
                    <td className="processes-date">{person.updatedAt === person.createdAt ? '—' : shortDate(person.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {view.status === 'ready' && view.nextCursor && (
          <div className="people-limit">
            <p className="panel-note" role="status">Mostrando {view.people.length} pessoas em ordem alfabética. Há mais pessoas cadastradas.</p>
            <Button onClick={() => loadMore(view.nextCursor!)} isDisabled={view.loadingMore}>{view.loadingMore ? 'Carregando…' : 'Mostrar mais'}</Button>
          </div>
        )}
      </section>
      <AnimatePresence>
        {shown && (
          <PersonDialog key={shown.mode === 'open' ? shown.personId : 'new'} target={shown} canManage={canManage} canDelete={canDelete} onCancel={close} onSaved={done} onDeleted={deleted} />
        )}
      </AnimatePresence>
    </>
  );
}
