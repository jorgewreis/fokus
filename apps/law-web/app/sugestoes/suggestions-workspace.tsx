'use client';

import { LAW_SUGGESTION_KIND_LABELS, LAW_SUGGESTION_KINDS, lawSuggestionStatusLabel, type LawNoticeBell, type LawSuggestion, type LawSuggestionPage } from '@fokus/contracts';
import { Button, EmptyState, LoadingState, PageHeading, PageShell, StateCard, useToast } from '@fokus/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AnimatePresence } from 'motion/react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { lawSend } from '../../lib/law-api';
import { invalidateLaw, lawQuery } from '../../lib/law-query';
import { useDebouncedValue } from '../../lib/use-debounced-value';
import { BELL_PATH } from '../notice-bell-model';
import { BetaCheckin } from './beta-checkin';
import { SuggestionCard } from './suggestion-card';
import { SuggestionDialog } from './suggestion-dialog';
import { failureText, listPath, STEPS, viewFrom, VIEWS, type View } from './suggestions-model';
import './sugestoes.css';

const EMPTY_TEXT: Readonly<Record<View, string>> = {
  todas: 'A equipe publica aqui as sugestões depois de analisá-las. A sua fica em Minhas desde o envio.',
  minhas: 'O que você enviar aparece aqui, com a situação e a resposta da equipe.',
  novidades: 'O que for implementado ou corrigido a partir das sugestões aparece aqui.',
};

/**
 * Sugestões, problemas e pedidos de quem usa o Law, com o andamento e a resposta da equipe do Fokus Cloud (Jorge, 29/12/2026). Todas as
 * unidades veem as publicadas, sem autor nem unidade; o que ainda não foi publicado só aparece para quem enviou.
 */
export function SuggestionsWorkspace() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const view = viewFrom(params.get('ver'));
  const [filters, setFilters] = useState({ kind: '', status: '', search: '' });
  const [page, setPage] = useState(1);
  const [writing, setWriting] = useState(false);
  const [voting, setVoting] = useState<number | null>(null);
  const search = useDebouncedValue(filters.search, filters.search ? 350 : 0);
  const list = useQuery({ ...lawQuery<LawSuggestionPage>(listPath({ ...filters, search, view, page })), placeholderData: keepPreviousData });
  const beta = useQuery(lawQuery<LawNoticeBell>(BELL_PATH)).data?.beta ?? null;

  const show = (next: View) => { setPage(1); router.replace(next === 'todas' ? pathname : `${pathname}?ver=${next}`, { scroll: false }); };
  const filter = (changes: Partial<typeof filters>) => { setPage(1); setFilters((current) => ({ ...current, ...changes })); };
  const filtered = Boolean(filters.kind || filters.status || filters.search);

  async function vote(item: LawSuggestion) {
    setVoting(item.id);
    try {
      await lawSend('PUT', `/suggestions/${item.id}/vote`, { wanted: !item.wanted });
      await invalidateLaw('/suggestions');
    } catch (error) {
      toast({ message: failureText(error), tone: 'alert' });
    } finally {
      setVoting(null);
    }
  }
  async function sent(code: string) {
    setWriting(false);
    setFilters({ kind: '', status: '', search: '' });
    show('minhas');
    toast({ message: `${code} enviada. Você recebe um aviso no sino quando a equipe responder.` });
    await invalidateLaw('/suggestions');
  }

  return (
    <PageShell className="sg-page">
      <PageHeading title="Sugestões" description="Conte o que melhorar, peça uma novidade ou informe um problema, e acompanhe a resposta da equipe."
        actions={<Button action="create" className="act-main" onClick={() => setWriting(true)}>Nova sugestão</Button>} />
      {beta && <BetaCheckin period={beta} />}
      <div className="sg-bar">
        <div className="sg-tabs" role="group" aria-label="Quais sugestões mostrar">
          {(Object.keys(VIEWS) as View[]).map((key) => <button key={key} type="button" aria-pressed={key === view} onClick={() => show(key)}>{VIEWS[key]}</button>)}
        </div>
        <input type="search" aria-label="Buscar sugestões" placeholder="Buscar" maxLength={120} value={filters.search} onChange={(event) => filter({ search: event.target.value })} />
        <select aria-label="Tipo" value={filters.kind} onChange={(event) => filter({ kind: event.target.value })}>
          <option value="">Todos os tipos</option>
          {LAW_SUGGESTION_KINDS.map((kind) => <option key={kind} value={kind}>{LAW_SUGGESTION_KIND_LABELS[kind]}</option>)}
        </select>
        {view !== 'novidades' && (
          <select aria-label="Situação" value={filters.status} onChange={(event) => filter({ status: event.target.value })}>
            <option value="">Todas as situações</option>
            {[...STEPS, 'rejeitada' as const].map((status) => <option key={status} value={status}>{status === 'concluida' ? 'Implementada ou corrigida' : lawSuggestionStatusLabel(status, 'melhoria')}</option>)}
          </select>
        )}
      </div>
      {list.isPending ? <LoadingState variant="lines" label="Carregando sugestões…" />
        : list.isError && !list.data ? (
          <StateCard tone="alert" title="Não foi possível carregar as sugestões">
            <p>Elas ficam no Fokus Cloud, que não respondeu agora. O restante do Law segue funcionando.</p>
            <button className="fs-btn act-retry" type="button" onClick={() => void list.refetch()}>Tentar novamente</button>
          </StateCard>
        ) : list.data.items.length === 0 ? (
          <EmptyState title={filtered ? 'Nenhuma sugestão com estes filtros' : 'Nada por aqui ainda'}
            action={filtered ? <Button action="clear" onClick={() => filter({ kind: '', status: '', search: '' })}>Limpar filtros</Button> : undefined}>
            <p>{filtered ? 'Mude a busca ou os filtros.' : EMPTY_TEXT[view]}</p>
          </EmptyState>
        ) : (
          <>
            <ul className="sg-list" aria-busy={list.isPlaceholderData}>
              {list.data.items.map((item) => <SuggestionCard key={item.id} item={item} busy={voting === item.id} onVote={() => void vote(item)} />)}
            </ul>
            {list.data.lastPage > 1 && (
              <nav className="sg-pages" aria-label="Páginas de sugestões">
                <Button action="step" isDisabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</Button>
                <span>Página {list.data.page} de {list.data.lastPage}</span>
                <Button action="step" isDisabled={page >= list.data.lastPage} onClick={() => setPage(page + 1)}>Próxima</Button>
              </nav>
            )}
          </>
        )}
      <AnimatePresence>{writing && <SuggestionDialog onClose={() => setWriting(false)} onSent={(code) => void sent(code)} />}</AnimatePresence>
    </PageShell>
  );
}
