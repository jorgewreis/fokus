import { count, day, type Label, moment, money } from '../shared/format';
import { Empty, Panel, Status } from '../shared/parts';
import type { CreditOrderStatus, CreditSales as Sales } from './types';

const STATUS: Record<CreditOrderStatus, Label> = {
    aguardando_pagamento: ['Aguardando pagamento', 'warning'], pago: ['Paga', 'success'], devolvendo: ['Devolução em andamento', 'warning'],
    devolvido: ['Devolvida', 'secondary'], estornado: ['Desfeita no Mercado Pago', 'danger'],
};
const credits = (value: number) => count(value, 'crédito', 'créditos');

/** O que o cliente comprou para esta unidade, no Law. Só consulta: a compra e a devolução são dele. */
export function CreditSales({ sales, timeZone }: { sales: Sales; timeZone: string }) {
    const detail = (order: Sales['orders'][number]) => {
        if (order.status === 'devolvido') return `${money(order.refund_amount ?? 0)} devolvidos, por ${credits(order.revoked_credits ?? 0)} sem uso.`;
        if (order.status === 'devolvendo') return order.refund_refused ? 'O Mercado Pago recusou a devolução. Há nova tentativa a cada 6 horas.' : 'O valor volta pelo Mercado Pago.';
        if (order.status === 'estornado') return order.revoked_credits === null ? 'Aguardando o Law retirar os créditos.' : `${count(order.revoked_credits, 'crédito retirado', 'créditos retirados')} do saldo.`;
        if (order.status === 'pago') return `${order.expires_at ? `Vale até ${day(order.expires_at)}.` : ''}${order.delivered ? '' : ' Aguardando o Law receber os créditos.'}`.trim();
        return null;
    };
    return (
        <Panel id="company-record-credit-sales" title="Compras de créditos" subtitle="Feitas pelo administrador da unidade, no Law. Não entram nos relatórios financeiros.">
            <Empty>{sales.pack ? <>Pacote mensal: <strong>{credits(sales.pack.credits)}</strong> por {money(sales.pack.amount)}, desde {day(sales.pack.created_at)}.{!sales.pack.confirmed && ' O Mercado Pago ainda não confirmou o valor novo da fatura.'}</> : 'Sem pacote mensal.'}</Empty>
            {sales.orders.length === 0 ? <Empty>Nenhuma compra registrada.</Empty> : (
                <>
                    <Empty>Recebido: <strong>{money(sales.received)}</strong>. Devolvido: {money(sales.refunded)}.</Empty>
                    <ul className="backoffice-entries">
                        {sales.orders.map((order) => {
                            const text = detail(order);
                            return (
                                <li key={order.id}>
                                    <div>
                                        <strong>{credits(order.credits)}, {money(order.amount)}</strong>
                                        <span>{order.kind === 'monthly' ? 'Pacote mensal' : 'Recarga avulsa'}, {moment(order.paid_at ?? order.created_at, timeZone)}</span>
                                        {text && <span>{text}</span>}
                                    </div>
                                    <Status value={order.status} labels={STATUS} />
                                </li>
                            );
                        })}
                    </ul>
                </>
            )}
        </Panel>
    );
}
