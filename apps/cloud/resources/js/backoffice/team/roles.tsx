import { Fragment } from 'react';
import type { PageContext } from '../page-context';
import { count } from '../shared/format';
import { AreaHeader, LoadError, Panel } from '../shared/parts';
import { useRequest } from '../shared/use-request';
import { PERMISSIONS } from './format';
import type { RolesResponse } from './types';

export function Roles({ context }: { context: PageContext }) {
    const { data, error, retry } = useRequest<RolesResponse>(context, '/backoffice/admins/roles', 'Não foi possível carregar os papéis.');
    return (
        <>
            <AreaHeader context={context} area="Equipe e acessos" title="Papéis" description="O que cada papel pode consultar e fazer no backoffice." />
            {error ? <LoadError message={error} onRetry={retry} />
                : !data ? <p className="backoffice-list-note" role="status">Carregando…</p> : <Matrix {...data} />}
        </>
    );
}

function Matrix({ roles, permissions }: RolesResponse) {
    const known = new Set(PERMISSIONS.flatMap(([, items]) => Object.keys(items)));
    const granted = new Map(permissions.map((permission) => [permission.code, permission.roles]));
    const groups = [
        ...PERMISSIONS.map(([name, items]) => ({ name, items: Object.entries(items).filter(([code]) => granted.has(code)) })),
        { name: 'Outras', items: permissions.filter(({ code }) => !known.has(code)).map(({ code, name }) => [code, name]) },
    ].filter(({ items }) => items.length > 0);

    return (
        <Panel id="team-roles-title" title="O que cada papel pode fazer" subtitle="Os papéis são fixos. Para mudar o de uma pessoa, abra a conta dela em Administradores.">
            <div className="fs-table-responsive backoffice-data-table">
                <table className="fs-table fs-table-records backoffice-matrix team-roles" aria-labelledby="team-roles-title">
                    <thead>
                        <tr>
                            <th className="backoffice-col--primary" scope="col">Permissão</th>
                            {roles.map(({ code, name, admins }) => <th key={code} scope="col">{name}<small>{count(admins, 'conta', 'contas')}</small></th>)}
                        </tr>
                    </thead>
                    <tbody>
                        {groups.map(({ name, items }) => (
                            <Fragment key={name}>
                                <tr className="team-roles__group"><th colSpan={roles.length + 1} scope="rowgroup">{name}</th></tr>
                                {items.map(([code = '', label]) => (
                                    <tr key={code}>
                                        <th className="backoffice-col--primary" scope="row">{label}</th>
                                        {roles.map((role) => {
                                            const included = granted.get(code)?.includes(role.code) ?? false;
                                            return <td key={role.code} className="backoffice-matrix__cell" data-label={role.name} data-included={included}>{included ? 'Sim' : 'Não'}</td>;
                                        })}
                                    </tr>
                                ))}
                            </Fragment>
                        ))}
                    </tbody>
                </table>
            </div>
        </Panel>
    );
}
