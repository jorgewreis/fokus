import type { PageContext } from '../page-context';
import { civilDay, moment, readable } from '../shared/format';
import { personStatus } from './format';
import { PagedPanel } from './paged-panel';
import { Status } from '../shared/parts';
import type { Person } from './types';

const COLUMNS = [
    { label: 'Pessoa', className: 'backoffice-col--primary' }, { label: 'Situação', className: 'backoffice-col--status' },
    { label: 'Perfil na empresa' }, { label: 'Unidades no Law' },
];
const DELIVERY = { aceito: 'O Law recebeu este acesso', falhou: 'O Law não recebeu este acesso' };

function Unit({ unit }: { unit: Person['units'][number] }) {
    return (
        <li data-status={unit.delivery ?? undefined}>
            <strong>{unit.name}</strong>
            <span>{unit.role}{unit.valid_until && `, até ${civilDay(unit.valid_until.slice(0, 10))}`}{unit.status !== 'ativo' && `, ${readable(unit.status).toLowerCase()}`}</span>
            <span className="company-record-delivery">{unit.delivery ? DELIVERY[unit.delivery] : 'Sem envio registrado'}</span>
        </li>
    );
}

export function PeopleTab({ context, companyId }: { context: PageContext; companyId: string }) {
    return (
        <PagedPanel<Person>
            context={context}
            id="company-record-people"
            title="Pessoas da empresa"
            subtitle="Quem tem vínculo, em quais unidades atua e se o Law já recebeu cada acesso. Os perfis internos do Law são editados pela própria unidade."
            query={`/backoffice/companies/${encodeURIComponent(companyId)}/people?per_page=20`}
            columns={COLUMNS}
            empty="Nenhuma pessoa vinculada a esta empresa."
            noun={['pessoa', 'pessoas']}
            row={(person) => (
                <>
                    <th className="backoffice-col--primary" scope="row" data-label="Pessoa">{person.name}<small>{person.email}</small></th>
                    <td className="backoffice-col--status" data-label="Situação">
                        <Status value={person.status} labels={personStatus} />
                        {person.invitation_expires_at && <small>{new Date(person.invitation_expires_at) < new Date() ? 'Venceu em' : 'Vence em'} {moment(person.invitation_expires_at)}</small>}
                    </td>
                    <td data-label="Perfil na empresa">{person.role}</td>
                    <td data-label="Unidades no Law">{person.units.length === 0 ? 'Sem unidade' : <ul className="company-record-units">{person.units.map((unit) => <Unit key={unit.id} unit={unit} />)}</ul>}</td>
                </>
            )}
        />
    );
}
