import { type FormEvent, useRef, useState } from 'react';
import type { PageContext } from '../page-context';
import { count, moment } from '../shared/format';
import { Alert, Empty, LoadError, type Notice, Panel, Status } from '../shared/parts';
import { errorText, useRequest } from '../shared/use-request';
import { CreditSales } from './credit-sales';
import type { LawUnit, MessageCredits as Credits } from './types';

const unavailable = {
    sem_configuracao: 'O envio ao Fokus Law não está configurado neste ambiente.',
    sem_resposta: 'O Law não respondeu: o saldo não pôde ser consultado agora.',
    recusado: 'O Law recusou a consulta do saldo. Confira a Saúde da plataforma.',
};
const credits = (value: number) => count(value, 'crédito', 'créditos');

/** Créditos pré-pagos do WhatsApp da unidade: saldo lido no Law, cortesias da equipe e, para quem vê pagamentos, as compras do cliente. */
export function MessageCredits({ context, companyId, unit, canGrant }: { context: PageContext; companyId: string; unit: LawUnit; canGrant: boolean }) {
    const path = `/backoffice/companies/${encodeURIComponent(companyId)}/law-units/${encodeURIComponent(unit.id)}/message-credits`;
    const { data, error, retry } = useRequest<Credits>(context, path, 'Não foi possível carregar os créditos.');
    const [updated, setUpdated] = useState<Credits | null>(null);
    const [amount, setAmount] = useState('');
    const [reason, setReason] = useState('');
    const [saving, setSaving] = useState(false);
    const [notice, setNotice] = useState<Notice | null>(null);
    // O mesmo identificador enquanto não houver confirmação: repetir depois de uma falha de rede não concede duas vezes.
    const requestId = useRef<string | null>(null);
    const current = updated ?? data;

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (saving) return;
        const value = Number(amount);
        const confirmed = await window.BackofficeDialog.confirm({
            title: `Conceder ${credits(value)}?`, message: `A cortesia vai para ${unit.name}. Cada crédito vale uma mensagem de WhatsApp. A concessão não pode ser desfeita por esta tela.`,
            confirmText: 'Conceder', variant: 'primary',
        });
        if (!confirmed || context.signal.aborted) return;
        setSaving(true);
        setNotice(null);
        requestId.current ??= crypto.randomUUID();
        try {
            const response = await context.api.request<Credits>(path, { method: 'POST', body: { request_id: requestId.current, amount: value, reason } });
            if (context.signal.aborted) return;
            requestId.current = null;
            setUpdated(response);
            setAmount('');
            setReason('');
            setNotice({ tone: 'success', text: response.state === 'normal' ? `${unit.name} recebeu ${credits(value)}.` : `Concessão registrada. O Law ainda não confirmou; o envio se repete a cada 5 minutos.` });
        } catch (failure) {
            if (context.signal.aborted) return;
            const status = (failure as { status?: number }).status;
            // Recusado pelo servidor: nada foi gravado, e o próximo pedido é outro.
            const refused = status !== undefined && status < 500 && status !== 408;
            if (refused) requestId.current = null;
            if (status === 409) {
                setUpdated(null);
                retry();
            }
            setNotice({ tone: 'danger', text: refused ? errorText(failure, 'O servidor recusou a concessão.') : 'Não houve confirmação. Tente de novo sem mudar os campos: o pedido não se repete.' });
        } finally {
            if (!context.signal.aborted) setSaving(false);
        }
    };

    return (
        <>
            <Panel id="company-record-credits" title="Créditos do WhatsApp" subtitle="Cada crédito vale uma mensagem. O saldo é lido no Law na hora.">
                {error && !current ? <LoadError message={error} onRetry={retry} /> : !current ? <p className="backoffice-list-note" role="status">Carregando…</p> : (
                    <>
                        {current.state !== 'normal' ? <Empty>{unavailable[current.state]}</Empty>
                            : <Empty>Saldo: <strong>{credits(current.balance ?? 0)}</strong>, de {(current.granted ?? 0).toLocaleString('pt-BR')} recebidos.</Empty>}
                        {current.grants.length > 0 && (
                            <ul className="backoffice-entries">
                                {current.grants.map((grant) => (
                                    <li key={grant.id}>
                                        <div><strong>{credits(grant.amount)} de cortesia</strong><span>{grant.reason}</span><span>{moment(grant.created_at, unit.time_zone)}{grant.created_by && `, por ${grant.created_by}`}</span></div>
                                        <Status value={grant.delivered ? 'sim' : 'nao'} labels={{ sim: ['No Law', 'success'], nao: ['Aguardando o Law', 'warning'] }} />
                                    </li>
                                ))}
                            </ul>
                        )}
                        {canGrant && unit.status === 'ativo' && (
                            <form className="company-record-link" aria-label="Conceder cortesia" onSubmit={(event) => void submit(event)}>
                                <label className="backoffice-field" htmlFor="company-record-credit-amount">
                                    <span>Quantidade de créditos</span>
                                    <input className="fs-form-control" id="company-record-credit-amount" type="number" inputMode="numeric" min={1} max={current.max_courtesy} step={1} required value={amount} onChange={(event) => setAmount(event.target.value)} />
                                </label>
                                <label className="backoffice-field" htmlFor="company-record-credit-reason">
                                    <span>Motivo (só a equipe vê)</span>
                                    <input className="fs-form-control" id="company-record-credit-reason" type="text" minLength={5} maxLength={300} required value={reason} onChange={(event) => setReason(event.target.value)} />
                                </label>
                                <p>Até {current.max_courtesy.toLocaleString('pt-BR')} por vez.</p>
                                <button className="fs-btn fs-btn-primary" type="submit" aria-disabled={saving || undefined}>{saving ? 'Concedendo…' : 'Conceder cortesia'}</button>
                            </form>
                        )}
                        {notice && <Alert {...notice} />}
                    </>
                )}
            </Panel>
            {current?.sales && <CreditSales sales={current.sales} timeZone={unit.time_zone} />}
        </>
    );
}
