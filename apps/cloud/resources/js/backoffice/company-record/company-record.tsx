import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from 'react';
import type { PageContext } from '../page-context';
import { AuditTab } from './audit-tab';
import { ContractTab } from './contract-tab';
import { day } from '../shared/format';
import { companyStatus } from './format';
import { LoadError, PageLink, Status } from '../shared/parts';
import { PaymentsTab } from './payments-tab';
import { PeopleTab } from './people-tab';
import { SummaryTab } from './summary-tab';
import type { CompanyRecord as Record, LawUnit, LawUnitOption } from './types';
import { UnitsTab } from './units-tab';
import { errorText } from '../shared/use-request';

// Cada aba pede a mesma permissão que a rota da API que a alimenta; sem ela, a aba não aparece.
const TABS = [
    { id: 'resumo', label: 'Resumo', permission: null },
    { id: 'unidades', label: 'Unidades', permission: null },
    { id: 'contrato', label: 'Contrato', permission: 'platform.subscriptions.manage' },
    { id: 'pagamentos', label: 'Pagamentos', permission: 'platform.payments.view' },
    { id: 'pessoas', label: 'Pessoas', permission: 'platform.users.view' },
    { id: 'auditoria', label: 'Auditoria', permission: 'platform.audit.view_commercial' },
] as const;
type TabId = (typeof TABS)[number]['id'];
type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; record: Record };

export function CompanyRecord({ context, companyId }: { context: PageContext; companyId: string }) {
    const [load, setLoad] = useState<Load>({ state: 'loading' });
    const tabs = TABS.filter(({ permission }) => permission === null || context.permissions.has(permission));
    const [tab, setTab] = useState<TabId>(() => tabs.find(({ id }) => id === new URLSearchParams(location.search).get('aba'))?.id ?? 'resumo');
    const [selectedId, setSelectedId] = useState<string | null>(() => new URLSearchParams(location.search).get('unidade'));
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
    // Ligada a unidade, o formulário dá lugar aos módulos: o foco segue para o novo título, depois da troca na tela.
    const focusModules = useRef(false);
    useEffect(() => {
        if (focusModules.current) document.getElementById('company-record-modules')?.focus();
        focusModules.current = false;
    }, [load]);

    const openTab = (next: TabId, focus = false) => {
        setTab(next);
        const params = new URLSearchParams(location.search);
        if (next === 'resumo') params.delete('aba'); else params.set('aba', next);
        params.delete('unidade');
        history.replaceState(history.state, '', `${location.pathname}?${params}`);
        if (focus) tabRefs.current.get(next)?.focus();
    };
    const selectUnit = (id: string) => {
        setSelectedId(id);
        const params = new URLSearchParams(location.search);
        params.set('unidade', id);
        history.replaceState(history.state, '', `${location.pathname}?${params}`);
    };
    const onTabKey = (event: KeyboardEvent) => {
        const index = tabs.findIndex(({ id }) => id === tab);
        const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        const target = tabs.at(next % tabs.length);
        if (target) openTab(target.id, true);
    };
    const replaceUnit = (unit: LawUnit) => setLoad((current) => current.state !== 'ready' ? current
        : { state: 'ready', record: { ...current.record, law: { ...current.record.law, units: current.record.law.units.map((item) => item.id === unit.id ? unit : item) } } });
    const resend = async (unit: LawUnit) => {
        setSending(unit.id);
        setResult(null);
        setSelectedId(unit.id);
        try {
            const response = await context.api.request<{ accepted: boolean; unit: LawUnit }>(`/backoffice/companies/${encodeURIComponent(companyId)}/law-units/${encodeURIComponent(unit.id)}/resend`, { method: 'POST' });
            if (context.signal.aborted) return;
            replaceUnit(response.unit);
            setResult(response.accepted
                ? { ok: true, text: `O Law recebeu os dados da ${unit.name}.` }
                : { ok: false, text: `O Law não confirmou todos os dados da ${unit.name}. Veja o motivo em Últimos envios.` });
        } catch (error) {
            if (!context.signal.aborted) setResult({ ok: false, text: errorText(error, 'Não foi possível reenviar agora.') });
        } finally {
            if (!context.signal.aborted) setSending(null);
        }
    };
    const link = async (unit: LawUnit, option: LawUnitOption) => {
        setSending(unit.id);
        setResult(null);
        setSelectedId(unit.id);
        try {
            const response = await context.api.request<{ accepted: boolean; unit: LawUnit }>(`/backoffice/companies/${encodeURIComponent(companyId)}/law-units/${encodeURIComponent(unit.id)}/link`, { method: 'POST', body: { law_unit: option.id } });
            if (context.signal.aborted) return true;
            const linked = `${unit.name} foi ligada à unidade ${option.name} (${option.organization}) do Law`;
            setResult(response.accepted
                ? { ok: true, text: `${linked}, que já recebeu o plano e os acessos.` }
                : { ok: false, text: `${linked}, mas ele não confirmou todos os dados. Veja o motivo em Últimos envios e reenvie.` });
            focusModules.current = true;
            replaceUnit(response.unit);
            return true;
        } catch (error) {
            if (context.signal.aborted) return false;
            // 503 também vem do servidor antes de qualquer alteração. Nos demais erros internos, a ligação pode ter sido feita.
            const status = (error as { status?: number }).status;
            const refused = status === 503 || (status && status < 500 && status !== 408);
            setResult({ ok: false, text: refused ? errorText(error, 'O servidor recusou a ligação.') : 'Não houve confirmação do servidor. Recarregue a ficha e confira a unidade antes de tentar de novo.' });
            return false;
        } finally {
            if (!context.signal.aborted) setSending(null);
        }
    };

    const back = <PageLink context={context} page="companies" href="/backoffice/empresas" className="company-record-back">Voltar para Empresas</PageLink>;
    if (load.state === 'loading') {
        return <>{back}<h1 className="fs-u-visually-hidden">Ficha da empresa</h1><p className="fs-alert fs-alert-info" role="status">Carregando a ficha da empresa…</p></>;
    }
    if (load.state === 'error') {
        return (
            <>
                {back}
                <h1 className="fs-u-visually-hidden">Ficha da empresa</h1>
                <LoadError message={load.message} onRetry={() => void fetchRecord()} />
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
                {tabs.map(({ id, label }) => (
                    <button key={id} ref={(node) => { if (node) tabRefs.current.set(id, node); }} className={`fs-nav-link${tab === id ? ' is-active' : ''}`} type="button" role="tab" id={`company-record-tab-${id}`} aria-selected={tab === id} aria-controls="company-record-panel" tabIndex={tab === id ? 0 : -1} onClick={() => openTab(id)}>{label}</button>
                ))}
            </div>

            {/* A região de aviso fica sempre no DOM para o leitor de tela anunciar a mudança de texto. */}
            <div className={result?.ok ? 'fs-alert fs-alert-success' : 'company-record-silent'} role="status">{result?.ok && result.text}</div>
            {result && !result.ok && <div className="fs-alert fs-alert-danger" role="alert">{result.text}</div>}

            <div className="company-record-panel" id="company-record-panel" role="tabpanel" aria-labelledby={`company-record-tab-${tab}`}>
                {tab === 'resumo' && (
                    <SummaryTab
                        context={context}
                        record={record}
                        onOpenUnit={(unit) => { openTab('unidades', true); selectUnit(unit.id); }}
                        onOpenPayments={tabs.some(({ id }) => id === 'pagamentos') ? () => openTab('pagamentos', true) : null}
                    />
                )}
                {tab === 'unidades' && <UnitsTab context={context} record={record} selected={selected} sending={sending} onSelect={(unit) => selectUnit(unit.id)} onResend={(unit) => void resend(unit)} onLink={link} />}
                {tab === 'contrato' && <ContractTab context={context} record={record} />}
                {tab === 'pagamentos' && <PaymentsTab context={context} companyId={companyId} />}
                {tab === 'pessoas' && <PeopleTab context={context} companyId={companyId} />}
                {tab === 'auditoria' && <AuditTab context={context} companyId={companyId} />}
            </div>
        </>
    );
}
