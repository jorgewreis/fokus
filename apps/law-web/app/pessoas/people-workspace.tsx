'use client';

import { AnimatePresence } from 'motion/react';
import { lawTaxIdQuery, type LawPeopleSummary, type LawPersonLabels, type LawPersonDetail, type LawPersonListItem, type LawPersonNature } from '@fokus/contracts';
import { Button, DataTable, EmptyState, LoadingState, PageShell, StateCard } from '@fokus/ui';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useHandedSearch, useSoughtText } from '../sought-text';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { readPeoplePage } from '../../lib/people-search';
import { invalidateLaw, lawQuery, lawQueryKey } from '../../lib/law-query';
import { shortDate } from '../processes/labels';
import { useLawSession } from '../session-context';
import { ExportDialog, ImportDialog } from './people-transfer';
import { PersonDialog, type PersonDialogTarget } from './person-dialog';
import { natureText } from './person-form-model';
import { ageOn, calendarDate } from './person-format';
import { todayInCourt } from '../../lib/dates';
import '../phone-list.css';

type View = { status: 'loading' } | { status: 'failed' }
  | { status: 'ready'; people: LawPersonListItem[]; nextCursor: string | null; loadingMore: boolean };

/** Contatos (REI-701): pessoas físicas e jurídicas da unidade, com busca, filtro por natureza, ficha e cadastro. */
export function PeopleWorkspace() {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('person.read'));
  const canManage = Boolean(allowed && authorization?.permissions.includes('person.manage'));
  // A API só concede person.delete a perfis com acesso a todos os graus de sigilo (REI-820).
  const canDelete = Boolean(canManage && authorization?.permissions.includes('person.delete'));
  // O arquivo reúne contatos de muita gente: fica com quem já pode ver o documento inteiro.
  const canExport = Boolean(allowed && authorization?.permissions.includes('person.document.reveal'));
  return (
    <PageShell className="tasks processes people phone-list">
      {!allowed && <ContactsHeading />}
      {allowed ? <People canManage={canManage} canDelete={canDelete} canExport={canExport} /> : (
        <StateCard title="Sem permissão para ver as pessoas">
          <p>Seu perfil não permite consultar o contatos. Fale com a chefia.</p>
        </StateCard>
      )}
    </PageShell>
  );
}

/** Título da tela. No celular, com o total e o cadastro ao lado, no lugar da explicação, como no Acervo. */
function ContactsHeading({ count, onCreate }: { count?: string; onCreate?: () => void }) {
  return (
    <header className="tasks-heading phone-list__heading">
      <h1>Contatos</h1>
      <p>Pessoas físicas e jurídicas cadastradas na unidade. O papel de cada uma (réu, vítima, testemunha…) é definido no vínculo com o processo.</p>
      <span className="on-phone" role="status">{count}</span>
      {onCreate && <Button action="create" className="on-phone" onClick={onCreate}>Nova<span className="visually-hidden"> pessoa</span></Button>}
    </header>
  );
}

const natures: ReadonlyArray<{ value: LawPersonNature | ''; label: string; total: 'total' | LawPersonNature }> = [
  { value: '', label: 'Todas', total: 'total' }, { value: 'natural', label: 'Físicas', total: 'natural' }, { value: 'legal', label: 'Jurídicas', total: 'legal' },
];
const dash = <span className="off-phone">—</span>;

function People({ canManage, canDelete, canExport }: { canManage: boolean; canDelete: boolean; canExport: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const sought = params.get('q');
  const [query, setQuery] = useSoughtText(sought);
  const [nature, setNature] = useState<LawPersonNature | ''>('');
  // A busca roda no servidor, sobre todo o cadastro, e espera a digitação parar.
  const [term, setTerm] = useState(sought ?? '');
  const [target, setTarget] = useState<PersonDialogTarget | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [profession, setProfession] = useState('');
  const [tag, setTag] = useState('');
  const labels = useQuery(lawQuery<LawPersonLabels>('/people/labels')).data;
  const [transfer, setTransfer] = useState<'import' | 'export' | null>(null);
  useHandedSearch(setQuery);

  // "Nova pessoa" no menu lateral abre o cadastro (?nova=pessoa).
  const wantsNew = params.get('nova') === 'pessoa';
  const shown: PersonDialogTarget | null = target ?? (wantsNew && canManage ? { mode: 'create' } : null);

  useEffect(() => {
    const timer = window.setTimeout(() => setTerm(query), query ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [query]);

  const listSearch = (cursor: string | null) => {
    // Sem `limit`: a página padrão da API (200) é a que a tela quer; o cursor pede a seguinte com os mesmos filtros.
    const search = new URLSearchParams();
    if (term.trim()) search.set('q', term.trim());
    if (nature) search.set('nature', nature);
    if (profession) search.set('profession', profession);
    if (tag) search.set('tag', tag);
    if (cursor) search.set('cursor', cursor);
    return search;
  };

  // Páginas por cursor, acrescentadas à lista já mostrada; os filtros são os mesmos da primeira página.
  // Ao mudar a busca ou o filtro, a lista anterior fica na tela até chegar a nova (keepPreviousData), como antes.
  const pages = useInfiniteQuery({
    queryKey: [...lawQueryKey(`/people?${listSearch(null).toString()}`), 'pages'],
    queryFn: ({ pageParam, signal }) => readPeoplePage(listSearch(pageParam), signal),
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
  const filtering = Boolean(query.trim() || nature || profession || tag);
  const partialTaxId = /^[\d\s.\-/]{3,}$/.test(query.trim()) && !lawTaxIdQuery(query);
  const total = summary && `${summary.total.toLocaleString('pt-BR')} ${summary.total === 1 ? 'pessoa' : 'pessoas'}`;
  return (
    <>
      <ContactsHeading count={total ?? ''} onCreate={canManage ? () => setTarget({ mode: 'create' }) : undefined} />
      {saved && <p className="people-saved" role="status">{saved}</p>}
      <section className="tasks-panel processes-panel law-glass" aria-label="Lista de pessoas">
        <div className="processes-toolbar">
          <div className="people-toolbar__search">
            <input type="search" placeholder="Buscar por nome ou CPF" aria-label="Buscar por nome, CPF ou CNPJ" value={query}
              onChange={(event) => setQuery(event.target.value)} />
            {/* Um filtro só, com três opções: no celular fica à vista, a um toque, sem o painel do Acervo. */}
            <div className="people-natures on-phone" role="group" aria-label="Mostrar">
              {natures.map((item) => (
                <button key={item.label} type="button" aria-pressed={nature === item.value} onClick={() => setNature(item.value)}>
                  {item.label}{summary && <span> {summary[item.total].toLocaleString('pt-BR')}</span>}
                </button>
              ))}
            </div>
            <select className="off-phone" aria-label="Natureza" value={nature} onChange={(event) => setNature(event.target.value as LawPersonNature | '')}>
              <option value="">Físicas e jurídicas</option>
              <option value="natural">Pessoas físicas</option>
              <option value="legal">Pessoas jurídicas</option>
            </select>
            {/* Os filtros só aparecem quando a unidade usa profissão ou etiqueta. */}
            {labels && labels.professions.length > 0 && (
              <select aria-label="Profissão" value={profession} onChange={(event) => setProfession(event.target.value)}>
                <option value="">Todas as profissões</option>
                {labels.professions.map((name) => <option key={name}>{name}</option>)}
              </select>
            )}
            {labels && labels.tags.length > 0 && (
              <select aria-label="Etiqueta" value={tag} onChange={(event) => setTag(event.target.value)}>
                <option value="">Todas as etiquetas</option>
                {labels.tags.map((name) => <option key={name}>{name}</option>)}
              </select>
            )}
            {total && <span className="panel-note off-phone">{total} na unidade</span>}
          </div>
          {(canManage || canExport) && (
            <div className="processes-actions-group">
              {/* O arquivo leva o que a tela mostra: enquanto a lista do filtro novo não chega, espera. */}
              {canExport && <Button action="export" isDisabled={term !== query || pages.isPlaceholderData} onClick={() => setTransfer('export')}>Exportar</Button>}
              {canManage && <Button action="add" onClick={() => setTransfer('import')}>Importar</Button>}
              {canManage && <Button action="create" onClick={() => setTarget({ mode: 'create' })}>Cadastrar pessoa</Button>}
            </div>
          )}
        </div>
        {view.status === 'loading' && <LoadingState variant="list" label="Carregando as pessoas…" />}
        {view.status === 'failed' && (
          <StateCard tone="alert" title="Não foi possível carregar as pessoas">
            <p>Nenhuma informação foi alterada. Tente de novo em instantes.</p>
            <Button action="retry" onClick={() => void pages.refetch()}>Tentar de novo</Button>
          </StateCard>
        )}
        {view.status === 'ready' && view.people.length === 0 && (
          <EmptyState illustration={filtering ? 'search' : 'people'} title={filtering ? 'Nenhuma pessoa encontrada' : 'Nenhuma pessoa cadastrada'}
            action={filtering ? <Button action="clear" onClick={() => { setQuery(''); setNature(''); setProfession(''); setTag(''); }}>Limpar filtros</Button> : undefined}>
            <p>{filtering
              ? (partialTaxId ? 'Para buscar pelo CPF ou CNPJ, digite o número completo.' : lawTaxIdQuery(query) ? 'Nenhum contato que você pode consultar tem este CPF ou CNPJ.' : 'Confira a grafia do nome ou mude os filtros.')
              : 'Cadastre as pessoas com documentos, endereços e contatos para vinculá-las depois aos processos.'}</p>
          </EmptyState>
        )}
        {view.status === 'ready' && view.people.length > 0 && (
          <DataTable className="task-table people-table phone-cards" scroll={{ className: 'task-table-scroll' }} rows={view.people} getRowId={(person) => person.id}
            columns={[
              { id: 'name', header: 'Nome', className: 'people-name', cell: (person) => (
                <>
                  <button type="button" className="processes-row" title={person.fullName} onClick={() => setTarget({ mode: 'open', personId: person.id })}>{person.fullName}</button>
                  {person.tradeName && <span className="people-trade-name">{person.tradeName}</span>}
                  {person.parentPath && <span className="people-trade-name">{person.parentPath}</span>}
                </>
              ) },
              { id: 'nature', header: 'Natureza', cell: (person) => (
                <span className="people-tags">
                  <span className="people-nature" data-nature={person.nature}>{natureText[person.nature].label}</span>
                  {person.detained && <span className="people-detained">Réu preso</span>}
                </span>
              ) },
              { id: 'labels', header: 'Profissão e etiquetas', cell: (person) => (!person.professions?.length && !person.tags?.length ? dash : (
                <>
                  {person.professions?.join(', ')}
                  {person.tags && person.tags.length > 0 && <span className="people-labels">{person.tags.map((name) => <span key={name}>{name}</span>)}</span>}
                </>
              )) },
              { id: 'birth', header: 'Nascimento', className: 'processes-date', cell: (person) => (!person.birthDate || person.nature === 'legal' ? dash
                : `${calendarDate(person.birthDate)} · ${ageOn(person.birthDate, today)} anos`) },
              { id: 'birthplace', header: 'Naturalidade', cell: (person) => person.birthplace ?? dash },
              { id: 'created', header: 'Cadastro', className: 'processes-date off-phone', cell: (person) => shortDate(person.createdAt) },
              { id: 'updated', header: 'Última alteração', className: 'processes-date off-phone', cell: (person) => (person.updatedAt === person.createdAt ? '—' : shortDate(person.updatedAt)) },
            ]} />
        )}
        {view.status === 'ready' && view.nextCursor && (
          <div className="people-limit">
            <p className="panel-note" role="status">Mostrando {view.people.length} pessoas em ordem alfabética. Há mais pessoas cadastradas.</p>
            <Button action="step" onClick={loadMore} isDisabled={view.loadingMore}>{view.loadingMore ? 'Carregando…' : 'Mostrar mais'}</Button>
          </div>
        )}
      </section>
      <AnimatePresence>
        {shown && (
          <PersonDialog key="person-dialog" target={shown} canManage={canManage} canDelete={canDelete}
            onCancel={close} onSaved={done} onDeleted={deleted} onNavigate={setTarget} />
        )}
        {transfer === 'import' && <ImportDialog key="import" onClose={() => setTransfer(null)} onImported={reload} />}
        {transfer === 'export' && <ExportDialog key="export" query={query.trim()} nature={nature} profession={profession} tag={tag} onClose={() => setTransfer(null)} />}
      </AnimatePresence>
    </>
  );
}
