import { type FormEvent, useState } from 'react';
import type { PageContext } from '../page-context';
import { count, day } from '../shared/format';
import { Pagination } from '../shared/pagination';
import { Alert, AreaHeader, Empty, FilterButton, ListToolbar, LoadError, Panel, Status } from '../shared/parts';
import { useAction } from '../shared/use-action';
import { useRequest } from '../shared/use-request';
import { KINDS, MODULES, STATUSES } from './format';
import { SuggestionRecord } from './record';
import type { SuggestionsResponse, SuggestionStatus } from './types';

const EMPTY = { status: '', kind: '', search: '', page: 1 };
type Filters = typeof EMPTY;

const query = (filters: Filters) => {
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(filters)) if (value !== '') params.set(name, String(value));
    return params.toString();
};

/** Triagem do que quem usa o Law sugere, pede ou informa. */
export function Suggestions({ context }: { context: PageContext }) {
    const [filters, setFilters] = useState<Filters>({ ...EMPTY, status: 'recebida' });
    const { data, error, loading, retry } = useRequest<SuggestionsResponse>(context, `/backoffice/law-suggestions?${query(filters)}`, 'Não foi possível carregar as sugestões.');
    const action = useAction(context, retry, 'a situação da sugestão');
    const [selected, setSelected] = useState(() => Number(new URLSearchParams(location.search).get('sugestao')) || null);
    const filter = (changes: Partial<Filters>) => setFilters((current) => ({ ...current, page: 1, ...changes }));
    const select = (id: number) => {
        action.clear();
        history.replaceState(history.state, '', `${location.pathname}?sugestao=${id}`);
        setSelected(id);
    };
    const submit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        // A busca vale para todas as situações: a parecida pode já ter sido respondida.
        const search = String(form.get('search') ?? '').trim();
        filter({ search, kind: String(form.get('kind') ?? ''), ...(search ? { status: '' } : {}) });
    };
    const total = data && Object.values(data.counts).reduce((sum, value) => sum + value, 0);

    return (
        <>
            <AreaHeader context={context} title="Sugestões do Law" description="O que quem usa o Fokus Law sugere, pede ou informa. Só você e o autor leem o texto original." />
            {action.notice && <Alert {...action.notice} />}
            <Panel id="suggestions-title" title={data ? count(data.meta.total, 'sugestão', 'sugestões') : 'Sugestões'} subtitle="Da mais recente à mais antiga. Abra uma para escrever o texto público e responder.">
                <div className="backoffice-filters" role="group" aria-label="Situação">
                    <FilterButton label="Todas" total={total} pressed={filters.status === ''} onClick={() => filter({ status: '' })} />
                    {(Object.keys(STATUSES) as SuggestionStatus[]).map((status) => (
                        <FilterButton key={status} label={STATUSES[status][0]} total={data ? data.counts[status] ?? 0 : null} pressed={filters.status === status} onClick={() => filter({ status })} />
                    ))}
                </div>
                <ListToolbar id="suggestions-search" formKey={`${filters.search}|${filters.kind}`} label="Buscar sugestões" filtered={Boolean(filters.search || filters.kind)} applied={filters.kind ? 1 : 0}
                    search={{ name: 'search', label: 'Buscar', placeholder: 'Código ou palavras do texto', maxLength: 120, value: filters.search }} onSubmit={submit} onClear={() => filter({ search: '', kind: '' })}>
                    <label className="fs-form-label backoffice-list-field" htmlFor="suggestions-kind">
                        <span>Tipo</span>
                        <select className="fs-form-select" id="suggestions-kind" name="kind" defaultValue={filters.kind}>
                            <option value="">Todos</option>
                            {Object.entries(KINDS).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
                        </select>
                    </label>
                </ListToolbar>
                {error ? <LoadError message={error} onRetry={retry} />
                    : !data ? <p className="backoffice-list-note" role="status">Carregando…</p>
                        : data.data.length === 0 ? <Empty>{filters.search || filters.kind ? 'Nenhuma sugestão com estes filtros.' : filters.status === 'recebida' ? 'Nenhuma sugestão esperando análise.' : 'Nenhuma sugestão nesta situação.'}</Empty> : (
                            <div className="fs-table-responsive backoffice-data-table" aria-busy={loading}>
                                <table className="fs-table fs-table-records fs-table-hover" aria-labelledby="suggestions-title">
                                    <thead>
                                        <tr>
                                            <th className="backoffice-col--primary" scope="col">Sugestão</th>
                                            <th scope="col">Tipo</th>
                                            <th scope="col">Unidade</th>
                                            <th scope="col">Pessoas</th>
                                            <th scope="col">Situação</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {data.data.map((item) => (
                                            <tr key={item.id} data-selected={item.id === selected || undefined}>
                                                <th className="backoffice-col--primary" scope="row" data-label="Sugestão">
                                                    <button className="backoffice-link" type="button" aria-pressed={item.id === selected} onClick={() => select(item.id)}>{item.code}</button>
                                                    <small>{item.public_title ?? item.original.title}</small>
                                                </th>
                                                <td data-label="Tipo">{KINDS[item.kind]}<small>{MODULES[item.module] ?? item.module}</small></td>
                                                <td data-label="Unidade">{item.unit ?? 'Unidade desligada'}<small>{item.company.name}</small></td>
                                                <td data-label="Pessoas">{item.votes}</td>
                                                <td data-label="Situação"><Status value={item.status} labels={STATUSES} /><small>{item.published ? 'Visível a todos' : 'Só o autor vê'}, {day(item.status_at)}</small></td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                {data && <Pagination label="Páginas de sugestões" meta={data.meta} loading={loading} onPage={(page) => filter({ page })} />}
            </Panel>
            {selected && <SuggestionRecord key={selected} context={context} id={selected} action={action} />}
        </>
    );
}
