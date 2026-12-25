import { useState } from 'react';
import type { PageContext } from '../page-context';
import { moment } from '../shared/format';
import { auditActor, auditLabel } from './format';
import { PagedPanel } from './paged-panel';
import type { AuditEvent } from './types';

const COLUMNS = [{ label: 'O que foi feito', className: 'backoffice-col--primary' }, { label: 'Quem fez' }, { label: 'Quando' }];

export function AuditTab({ context, companyId }: { context: PageContext; companyId: string }) {
    const [views, setViews] = useState(false);
    return (
        <PagedPanel<AuditEvent>
            context={context}
            id="company-record-audit"
            title="Auditoria da empresa"
            subtitle="Mudanças feitas pela equipe, pelo sistema e pelo meio de pagamento."
            action={(
                <label className="fs-check">
                    <input className="fs-check-input" type="checkbox" checked={views} onChange={(event) => setViews(event.target.checked)} />
                    <span className="fs-check-label">Mostrar consultas</span>
                </label>
            )}
            query={`/backoffice/companies/${encodeURIComponent(companyId)}/audit?views=${views ? 1 : 0}`}
            columns={COLUMNS}
            empty="Nenhuma mudança registrada para esta empresa."
            noun={['registro', 'registros']}
            row={(event) => (
                <>
                    <th className="backoffice-col--primary" scope="row" data-label="O que foi feito">{auditLabel(event.action)}</th>
                    <td data-label="Quem fez">{auditActor(event)}</td>
                    <td data-label="Quando"><time dateTime={event.created_at}>{moment(event.created_at)}</time></td>
                </>
            )}
        />
    );
}
