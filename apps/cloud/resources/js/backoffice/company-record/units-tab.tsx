import type { PageContext } from '../page-context';
import { count, moment } from '../shared/format';
import { deliveryLabel, moduleContract, moduleState, unitState } from './format';
import { Empty, PageLink, Panel, Status } from '../shared/parts';
import { LinkUnit } from './link-unit';
import { MessageCredits } from './message-credits';
import type { CompanyRecord, LawUnit, LawUnitOption } from './types';

interface Props {
    context: PageContext;
    record: CompanyRecord;
    selected: LawUnit | undefined;
    sending: string | null;
    onSelect: (unit: LawUnit) => void;
    onResend: (unit: LawUnit) => void;
    onLink: (unit: LawUnit, option: LawUnitOption) => Promise<boolean>;
}

/** O Law só abre com um chamado (ADR-0003): o que já está aberto para a unidade ou, sem ele, um novo já preenchido. */
function lawEntry({ company, support }: CompanyRecord, unit: LawUnit): string | null {
    if (!support?.law_account) return null;
    const ticket = support.by_unit[unit.id];
    if (ticket) return `?chamado=${ticket}&entrar=1`;
    // Só empresa e unidade ativas recebem chamado novo.
    return company.status === 'ativa' && unit.status === 'ativo' ? `?empresa=${encodeURIComponent(company.id)}&unidade=${encodeURIComponent(unit.id)}&entrar=1` : null;
}

export function UnitsTab({ context, record, selected, sending, onSelect, onResend, onLink }: Props) {
    const { units, enabled } = record.law;
    if (!selected) {
        return <Panel id="company-record-units" title="Unidades no Fokus Law"><Empty>Esta empresa ainda não tem unidades do Fokus Law.</Empty></Panel>;
    }
    const canResend = record.can_resend && enabled;
    const entry = lawEntry(record, selected);

    return (
        <>
            {!enabled && <div className="company-record-notice"><p>O envio ao Fokus Law não está configurado neste ambiente. Os dados abaixo mostram só o que já foi enviado.</p></div>}
            <Panel id="company-record-units" title="Unidades no Fokus Law" subtitle="Plano e módulos seguem para o Law a cada 15 minutos; os acessos, quando mudam.">
                <div className="fs-table-responsive backoffice-data-table">
                    <table className="fs-table fs-table-records fs-table-hover" aria-labelledby="company-record-units">
                        <thead>
                            <tr>
                                <th className="backoffice-col--primary" scope="col">Unidade</th>
                                <th className="backoffice-col--status" scope="col">Situação no Law</th>
                                <th scope="col">Último envio aceito</th>
                                <th className="backoffice-col--number" scope="col">Pessoas</th>
                                {canResend && <th className="backoffice-col--actions" scope="col"><span className="fs-u-visually-hidden">Ações</span></th>}
                            </tr>
                        </thead>
                        <tbody>
                            {units.map((unit) => (
                                <tr key={unit.id} data-selected={unit.id === selected.id || undefined}>
                                    <th className="backoffice-col--primary" scope="row" data-label="Unidade">
                                        <button className="company-record-unit" type="button" aria-pressed={unit.id === selected.id} onClick={() => onSelect(unit)}>{unit.name}</button>
                                        {unit.status !== 'ativo' && <small>Unidade inativa</small>}
                                    </th>
                                    <td className="backoffice-col--status" data-label="Situação no Law"><Status value={unit.state} labels={unitState} /></td>
                                    <td data-label="Último envio aceito">{unit.last_accepted_at ? moment(unit.last_accepted_at, unit.time_zone) : 'Nenhum'}</td>
                                    <td className="backoffice-col--number" data-label="Pessoas">
                                        {unit.people.toLocaleString('pt-BR')}
                                        {unit.pending_people > 0 && <small>{count(unit.pending_people, 'acesso não recebido', 'acessos não recebidos')}</small>}
                                    </td>
                                    {canResend && (
                                        <td className="backoffice-col--actions" data-label="Ações">
                                            {/* aria-disabled, e não disabled, para o foco do teclado ficar no botão durante o envio. */}
                                            {unit.state !== 'sem_vinculo' && (
                                                <button className="fs-btn fs-btn-outline-primary" type="button" aria-label={`Reenviar ${unit.name}`} aria-disabled={sending !== null || undefined} onClick={() => sending === null && onResend(unit)}>
                                                    {sending === unit.id ? 'Enviando' : 'Reenviar'}
                                                </button>
                                            )}
                                        </td>
                                    )}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </Panel>

            {selected.state === 'sem_vinculo' && canResend && selected.status === 'ativo' ? (
                <LinkUnit key={selected.id} context={context} companyId={record.company.id} unit={selected} busy={sending !== null} onLink={onLink} />
            ) : selected.state === 'sem_vinculo' ? (
                <Panel id="company-record-modules" title={selected.name}><Empty>Esta unidade existe no Cloud, mas ainda não foi ligada a uma unidade do Law. Sem a ligação, nada é enviado.{selected.status !== 'ativo' && ' Reative a unidade para ligá-la.'}</Empty></Panel>
            ) : (
                <div className="backoffice-columns">
                    <Panel
                        id="company-record-modules" title={`Módulos da ${selected.name}`} subtitle="A situação no contrato e, ao lado, o que o Law já recebeu."
                        action={entry && <PageLink context={context} page="team-support" href="/backoffice/suporte" search={entry} className="fs-btn fs-btn-primary">Abrir no Law</PageLink>}
                    >
                        {selected.modules.length === 0 ? <Empty>Nenhum módulo contratado.</Empty> : (
                            <ul className="backoffice-entries">
                                {selected.modules.map((module) => (
                                    <li key={module.code}>
                                        <div><strong>{module.name}</strong><span>{module.state === 'a_retirar' ? 'Fora do contrato' : moduleContract[module.status] ?? module.status}</span></div>
                                        <Status value={module.state} labels={moduleState} />
                                    </li>
                                ))}
                            </ul>
                        )}
                        <p className="company-record-footnote">Processos, partes e documentos da unidade ficam apenas no Fokus Law.{record.support?.law_account === false && ' Para abrir a unidade no Law, vincule a sua conta de suporte em Administradores.'}</p>
                    </Panel>
                    <Panel id="company-record-deliveries" title="Últimos envios">
                        {selected.deliveries.length === 0 ? <Empty>Nenhum envio registrado ainda.</Empty> : (
                            <ul className="backoffice-timeline">
                                {selected.deliveries.map((delivery) => {
                                    const { subject, result } = deliveryLabel(delivery);
                                    return (
                                        <li key={delivery.id} data-status={delivery.status}>
                                            <time dateTime={delivery.attempted_at}>{moment(delivery.attempted_at, selected.time_zone)}</time>
                                            <div><strong>{result}</strong><span>{subject}</span></div>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </Panel>
                </div>
            )}
            {selected.state !== 'sem_vinculo' && <MessageCredits key={selected.id} context={context} companyId={record.company.id} unit={selected} canGrant={canResend} />}
        </>
    );
}
