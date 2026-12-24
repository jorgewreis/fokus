import type { PageContext } from '../page-context';
import { day, moment, money } from '../shared/format';
import { paymentStatus } from './format';
import { PagedPanel } from './paged-panel';
import { Status } from '../shared/parts';
import type { Payment } from './types';

const COLUMNS = [
    { label: 'Cobrança', className: 'backoffice-col--primary' }, { label: 'Status', className: 'backoffice-col--status' },
    { label: 'Valor', className: 'backoffice-col--number' }, { label: 'Período' }, { label: 'Pago em' },
];

export function PaymentsTab({ context, companyId }: { context: PageContext; companyId: string }) {
    return (
        <PagedPanel<Payment>
            context={context}
            id="company-record-payments"
            title="Pagamentos"
            subtitle="Todas as cobranças da empresa, da mais recente à mais antiga."
            query={`/backoffice/payments?company_id=${encodeURIComponent(companyId)}&per_page=20`}
            columns={COLUMNS}
            empty="Nenhuma cobrança registrada para esta empresa."
            noun={['cobrança', 'cobranças']}
            row={(payment) => (
                <>
                    <th className="backoffice-col--primary" scope="row" data-label="Cobrança">{moment(payment.created_at)}</th>
                    <td className="backoffice-col--status" data-label="Status"><Status value={payment.status} labels={paymentStatus} /></td>
                    <td className="backoffice-col--number" data-label="Valor">{money(payment.amount)}</td>
                    <td data-label="Período">{payment.billing_period_starts_at && payment.billing_period_ends_at ? `${day(payment.billing_period_starts_at)} a ${day(payment.billing_period_ends_at)}` : 'Não informado'}</td>
                    <td data-label="Pago em">{payment.paid_at ? moment(payment.paid_at) : 'Ainda não pago'}</td>
                </>
            )}
        />
    );
}
