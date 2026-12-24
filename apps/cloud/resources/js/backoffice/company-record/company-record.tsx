import { type KeyboardEvent, type MouseEvent, useCallback, useEffect, useRef, useState } from 'react';
import type { PageContext } from '../page-context';
import { companyStatus, day } from './format';
import { Status } from './parts';
import { SummaryTab } from './summary-tab';
import type { CompanyRecord as Record, LawUnit } from './types';
import { UnitsTab } from './units-tab';

const TABS = [{ id: 'resumo', label: 'Resumo' }, { id: 'unidades', label: 'Unidades' }] as const;
type TabId = (typeof TABS)[number]['id'];
type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; record: Record };

const readTab = (): TabId => (new URLSearchParams(location.search).get('aba') === 'unidades' ? 'unidades' : 'resumo');
const errorText = (error: unknown, fallback: string) => (error instanceof Error && error.message) || fallback;

export function CompanyRecord({ context, companyId }: { context: PageContext; companyId: string }) {
    const [load, setLoad] = useState<Load>({ state: 'loading' });
    const [tab, setTab] = useState<TabId>(readTab);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [sending, setSending] = useState<string | null>(null);
    const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
    const tabRefs = useRef(new Map<TabId, HTMLButtonElement>());

    const fetchRecord = useCallback(async () => {
        setLoad({ state: 'loading' });
        try {
            const record = await context.api.request<Record>(`/backoffice/companies/${encodeURIComponent(companyId)}/record`, { signal: context.signal });
            if (!context.signal.aborted) setLoad({ state: 'ready', record });
        } catch (error) {
            if (!context.signal.aborted) setLoad({ state: 'error', message: errorText(error, 'Não foi possível carregar a empresa.') });
        }
    }, [companyId, context]);
    useEffect(() => { void fetchRecord(); }, [fetchRecord]);

    const openTab = (next: TabId, focus = false) => {
        setTab(next);
        const params = new URLSearchParams(location.search);
        if (next === 'resumo') params.delete('aba'); else params.set('aba', next);
        history.replaceState(history.state, '', `${location.pathname}?${params}`);
        if (focus) tabRefs.current.get(next)?.focus();
    };
    const onTabKey = (event: KeyboardEvent) => {
        const index = TABS.findIndex(({ id }) => id === tab);
        const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: TABS.length - 1 }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        const target = TABS.at(next % TABS.length);
        if (target) openTab(target.id, true);
    };
    const backToList = (event: MouseEvent) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        void context.router.navigate('companies');
    };

    const resend = async (unit: LawUnit) => {
        setSending(unit.id);
        setResult(null);
        setSelectedId(unit.id);
        try {
            const response = await context.api.request<{ accepted: boolean; unit: LawUnit }>(`/backoffice/companies/${encodeURIComponent(companyId)}/law-units/${encodeURIComponent(unit.id)}/resend`, { method: 'POST' });
            if (context.signal.aborted) return;
            setLoad((current) => current.state !== 'ready' ? current : { state: 'ready', record: { ...current.record, law: { ...current.record.law, units: current.record.law.units.map((item) => item.id === unit.id ? response.unit : item) } } });
            setResult(response.accepted
                ? { ok: true, text: `O Law recebeu os dados da ${unit.name}.` }
                : { ok: false, text: `O Law não confirmou todos os dados da ${unit.name}. Veja o motivo em Últimos envios.` });
        } catch (error) {
            if (!context.signal.aborted) setResult({ ok: false, text: errorText(error, 'Não foi possível reenviar agora.') });
        } finally {
            if (!context.signal.aborted) setSending(null);
        }
    };

    const back = <a className="company-record-back" href="/backoffice/empresas" onClick={backToList}>Voltar para Empresas</a>;
    if (load.state === 'loading') {
        return <>{back}<h1 className="fs-u-visually-hidden">Ficha da empresa</h1><p className="fs-alert fs-alert-info" role="status">Carregando a ficha da empresa…</p></>;
    }
    if (load.state === 'error') {
        return (
            <>
                {back}
                <h1 className="fs-u-visually-hidden">Ficha da empresa</h1>
                <div className="fs-alert fs-alert-danger" role="alert"><p>{load.message}</p></div>
                <button className="fs-btn fs-btn-outline-primary" type="button" onClick={() => void fetchRecord()}>Tentar novamente</button>
            </>
        );
    }

    const { record } = load;
    const units = record.law.units;
    // Sem escolha, abre a unidade com problema; se não houver, a primeira.
    const selected = units.find((unit) => unit.id === selectedId) ?? units.find((unit) => unit.state === 'desatualizada') ?? units[0];

    return (
        <>
            {back}
            <header className="fs-page-layout backoffice-list-header">
                <div className="fs-page-header-display">
                    <span>Ficha da empresa</span>
                    <h1>{record.company.legal_name}</h1>
                    <p>{record.law.contract?.plan_name ?? 'Sem plano do Fokus Law'}{record.company.created_at && `, cliente desde ${day(record.company.created_at)}`}</p>
                </div>
                <Status value={record.company.status} labels={companyStatus} />
            </header>

            <div className="fs-tabs backoffice-list-tabs" role="tablist" aria-label="Seções da ficha" onKeyDown={onTabKey}>
                {TABS.map(({ id, label }) => (
                    <button key={id} ref={(node) => { if (node) tabRefs.current.set(id, node); }} className={`fs-nav-link${tab === id ? ' is-active' : ''}`} type="button" role="tab" id={`company-record-tab-${id}`} aria-selected={tab === id} aria-controls="company-record-panel" tabIndex={tab === id ? 0 : -1} onClick={() => openTab(id)}>{label}</button>
                ))}
            </div>

            {/* A região de aviso fica sempre no DOM para o leitor de tela anunciar a mudança de texto. */}
            <div className={result?.ok ? 'fs-alert fs-alert-success' : 'company-record-silent'} role="status">{result?.ok && result.text}</div>
            {result && !result.ok && <div className="fs-alert fs-alert-danger" role="alert">{result.text}</div>}

            <div className="company-record-panel" id="company-record-panel" role="tabpanel" aria-labelledby={`company-record-tab-${tab}`}>
                {tab === 'resumo'
                    ? <SummaryTab record={record} onOpenUnit={(unit) => { setSelectedId(unit.id); openTab('unidades', true); }} />
                    : <UnitsTab record={record} selected={selected} sending={sending} onSelect={(unit) => setSelectedId(unit.id)} onResend={(unit) => void resend(unit)} />}
            </div>
        </>
    );
}
