'use client';

import { AnimatePresence } from 'motion/react';
import { isLawPeopleListPage, type LawPeopleSummary, type LawPersonDetail, type LawPersonListItem, type LawPersonNature } from '@fokus/contracts';
import { Button, DataTable, EmptyState, LoadingState, PageShell, StateCard } from '@fokus/ui';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { lawGet } from '../../lib/law-api';
import { invalidateLaw, lawQuery, lawQueryKey } from '../../lib/law-query';
import { shortDate } from '../processes/labels';
import { useLawSession } from '../session-context';
import { PersonDialog, type PersonDialogTarget } from './person-dialog';
import { natureText } from './person-form-model';
import { ageOn, calendarDate } from './person-format';
import { todayInCourt } from '../../lib/dates';

type View = { status: 'loading' } | { status: 'failed' }
  | { status: 'ready'; people: LawPersonListItem[]; nextCursor: string | null; loadingMore: boolean };

/** Contatos (REI-701): pessoas físicas e jurídicas da unidade, com busca, filtro por natureza, ficha e cadastro. */
export function PeopleWorkspace() {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('person.read'));
  const canManage = Boolean(allowed && authorization?.permissions.includes('person.manage'));
  // A API só concede person.delete a perfis com acesso a todos os graus de sigilo (REI-820).
  const canDelete = Boolean(canManage && authorization?.permissions.includes('person.delete'));
  return (
    <PageShell className="tasks processes people">
      <header className="tasks-heading">
        <h1>Contatos</h1>
        <p>Pessoas físicas e jurídicas cadastradas na unidade. O papel de cada uma (réu, vítima, testemunha…) é definido no vínculo com o processo.</p>
      </header>
      {allowed ? <People canManage={canManage} canDelete={canDelete} /> : (
        <StateCard title="Sem permissão para ver as pessoas">
          <p>Seu perfil não permite consultar o contatos. Fale com a chefia.</p>
        </StateCard>
      )}
    </PageShell>
  );
}

function People({ canManage, canDelete }: { canManage: boolean; canDelete: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  // Texto vindo da busca geral (REI-891), também com a lista já aberta.
  const sought = params.get('q');
  const [query, setQuery] = useState(sought ?? '');
  const [seenSought, setSeenSought] = useState(sought);
  if (sought !== seenSought) {
    setSeenSought(sought);
    // Sem `q` (voltar da busca), a lista volta inteira.
    setQuery(sought ?? '');
  }
  const [nature, setNature] = useState<LawPersonNature | ''>('');
  // A busca roda no servidor, sobre todo o cadastro, e espera a digitação parar.
  const [term, setTerm] = useState(sought ?? '');
  const [target, setTarget] = useState<PersonDialogTarget | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  // "Nova pessoa" no menu lateral abre o cadastro (?nova=pessoa).
  const wantsNew = params.get('nova') === 'pessoa';
  const shown: PersonDialogTarget | null = target ?? (wantsNew && canManage ? { mode: 'create' } : null);

  useEffect(() => {
    const timer = window.setTimeout(() => setTerm(query), query ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [query]);

  const listPath = (cursor: string | null) => {
    // Sem `limit`: a página padrão da API (200) é a que a tela quer; o cursor pede a seguinte com os mesmos filtros.
    const search = new URLSearchParams();
    if (term.trim()) search.set('q', term.trim());
    if (nature) search.set('nature', nature);
    if (cursor) search.set('cursor', cursor);
    return `/people?${search.toString()}`;
  };

  // Páginas por cursor, acrescentadas à lista já mostrada; os filtros são os mesmos da primeira página.
  // Ao mudar a busca ou o filtro, a lista anterior fica na tela até chegar a nova (keepPreviousData), como antes.
  const pages = useInfiniteQuery({
    queryKey: [...lawQueryKey(listPath(null)), 'pages'],
    queryFn: ({ pageParam, signal }) => lawGet(listPath(pageParam), isLawPeopleListPage, { signal }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    placeholderData: keepPreviousData,
  });
  const lastPage = pages.data?.pages.at(-1);
  // Falha é não ter o que mostrar: uma página seguinte que não vem mantém as já carregadas.
  const view: View = pages.data
    ? { status: 'ready', people: pages.data.pages.flatMap((page) => page.people), nextCursor: lastPage?.nextCursor ?? null, loadingMore: pages.isFetchingNextPage }
    : pages.isError && !pages.isFetching ? { status: 'failed' } : { status: 'loading' };
  const loadMore = () => void pages.fetchNextPage();
  // O total é complemento: sem ele, a lista segue igual.
  const summary = useQuery(lawQuery<LawPeopleSummary>('/people/summary')).data ?? null;
  /** Relê a lista e o total depois de cadastrar, editar ou excluir. */
  const reload = () => void invalidateLaw('/people');

  function close() {
    setTarget(null);
    if (wantsNew) router.replace(pathname);
  }

  function done(person: LawPersonDetail, created: boolean) {
    setSaved(`${person.fullName}: ${created ? 'cadastro feito' : 'cadastro atualizado'}.`);
    close();
    reload();
  }

  function deleted(person: LawPersonDetail) {
    setSaved(`${person.fullName}: pessoa excluída.`);
    close();
    reload();
  }

  const today = todayInCourt();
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
          <StateCard tone="alert" title="Não foi possível carregar as pessoas">
            <p>Nenhuma informação foi alterada. Tente de novo em instantes.</p>
            <Button onClick={() => void pages.refetch()}>Tentar de novo</Button>
          </StateCard>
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
          <DataTable className="task-table people-table" scroll={{ className: 'task-table-scroll' }} rows={view.people} getRowId={(person) => person.id}
            columns={[
              { id: 'name', header: 'Nome', className: 'people-name', cell: (person) => (
                <>
                  <button type="button" className="processes-row" onClick={() => setTarget({ mode: 'open', personId: person.id })}>{person.fullName}</button>
                  {person.tradeName && <span className="people-trade-name">{person.tradeName}</span>}
                  {person.parentPath && <span className="people-trade-name">{person.parentPath}</span>}
                </>
              ) },
              { id: 'nature', header: 'Natureza', cell: (person) => natureText[person.nature].label },
              { id: 'birth', header: 'Nascimento ou constituição', className: 'processes-date', cell: (person) => (!person.birthDate ? '—' : person.nature === 'legal'
                ? calendarDate(person.birthDate)
                : `${calendarDate(person.birthDate)} · ${ageOn(person.birthDate, today)} anos`) },
              { id: 'birthplace', header: 'Naturalidade', cell: (person) => person.birthplace ?? '—' },
              { id: 'created', header: 'Cadastro', className: 'processes-date', cell: (person) => shortDate(person.createdAt) },
              { id: 'updated', header: 'Última alteração', className: 'processes-date', cell: (person) => (person.updatedAt === person.createdAt ? '—' : shortDate(person.updatedAt)) },
            ]} />
        )}
        {view.status === 'ready' && view.nextCursor && (
          <div className="people-limit">
            <p className="panel-note" role="status">Mostrando {view.people.length} pessoas em ordem alfabética. Há mais pessoas cadastradas.</p>
            <Button onClick={loadMore} isDisabled={view.loadingMore}>{view.loadingMore ? 'Carregando…' : 'Mostrar mais'}</Button>
          </div>
        )}
      </section>
      <AnimatePresence>
        {shown && (
          <PersonDialog key="person-dialog" target={shown} canManage={canManage} canDelete={canDelete}
            onCancel={close} onSaved={done} onDeleted={deleted} onNavigate={setTarget} />
        )}
      </AnimatePresence>
    </>
  );
}
