import { type FormEvent, useState } from 'react';
import type { PageContext } from '../page-context';
import { count } from '../shared/format';
import { Empty, LoadError, Panel } from '../shared/parts';
import { useRequest } from '../shared/use-request';
import type { LawUnit, LawUnitOption, LawUnitOptions } from './types';

const unavailable = {
    sem_configuracao: 'O envio ao Fokus Law não está configurado neste ambiente.',
    sem_resposta: 'O Law não respondeu. Tente de novo em alguns minutos.',
    recusado: 'O Law recusou a consulta das unidades. Confira a Saúde da plataforma.',
};

interface Props {
    context: PageContext;
    companyId: string;
    unit: LawUnit;
    busy: boolean;
    /** Verdadeiro quando a ligação foi feita; falso devolve o formulário com a lista atualizada. */
    onLink: (unit: LawUnit, option: LawUnitOption) => Promise<boolean>;
}

export function LinkUnit({ context, companyId, unit, busy, onLink }: Props) {
    const { data, error, retry } = useRequest<LawUnitOptions>(context, `/backoffice/companies/${encodeURIComponent(companyId)}/law-units/${encodeURIComponent(unit.id)}/link`, 'Não foi possível carregar as unidades do Law.');
    const [chosenId, setChosenId] = useState('');
    const units = data?.units ?? [];
    const chosen = units.find(({ id }) => id === chosenId);
    const organizations = [...new Set(units.map(({ organization }) => organization))];

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (!chosen || busy) return;
        const people = unit.people === 0 ? '' : ` ${count(unit.people, 'pessoa desta unidade recebe', 'pessoas desta unidade recebem')} acesso a ela.`;
        // Ligar à unidade errada abre os processos dela a outra equipe.
        const inUse = chosen.people === 0 ? '' : ` No Law, ${count(chosen.people, 'pessoa já usa', 'pessoas já usam')} esta unidade: confirme que é a mesma.`;
        const confirmed = await window.BackofficeDialog.confirm({
            title: `Ligar ${unit.name} ao Law?`,
            message: `O plano e os módulos seguem para a unidade ${chosen.name} (${chosen.organization}) do Law.${people}${inUse} A ligação não pode ser desfeita por esta tela.`,
            confirmText: 'Ligar unidade',
            variant: 'primary',
        });
        if (confirmed && !await onLink(unit, chosen) && !context.signal.aborted) retry();
    };

    return (
        <Panel id="company-record-modules" title={`Ligar ${unit.name} ao Law`} subtitle="Escolha a unidade que já existe no Fokus Law. Sem a ligação, nada é enviado.">
            {error ? <LoadError message={error} onRetry={retry} />
                : !data ? <p className="backoffice-list-note" role="status">Carregando…</p>
                    : data.state !== 'normal' ? <LoadError message={unavailable[data.state]} onRetry={retry} />
                        : units.length === 0 ? (
                            <Empty>{data.linked > 0 ? 'Todas as unidades do Law já estão ligadas a uma unidade do Cloud.' : 'O Law ainda não tem unidades ativas.'} Crie a unidade no Law e volte aqui para ligá-la.</Empty>
                        ) : (
                            <form className="company-record-link" aria-labelledby="company-record-modules" onSubmit={(event) => void submit(event)}>
                                <label className="backoffice-field" htmlFor="company-record-law-unit">
                                    <span>Unidade no Fokus Law</span>
                                    <select className="fs-form-select" id="company-record-law-unit" value={chosen?.id ?? ''} onChange={(event) => setChosenId(event.target.value)} aria-describedby="company-record-law-unit-note" required>
                                        <option value="">Escolha a unidade</option>
                                        {organizations.map((organization) => (
                                            <optgroup key={organization} label={organization}>{units.filter((option) => option.organization === organization).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</optgroup>
                                        ))}
                                    </select>
                                </label>
                                <p id="company-record-law-unit-note">
                                    {!chosen ? 'Só aparecem as unidades que ainda não estão ligadas.'
                                        : chosen.people === 0 ? `Organização: ${chosen.organization}. Ninguém tem acesso a esta unidade no Law ainda.`
                                            : `Organização: ${chosen.organization}. ${count(chosen.people, 'pessoa já tem', 'pessoas já têm')} acesso a esta unidade no Law.`}
                                </p>
                                <button className="fs-btn fs-btn-primary" type="submit" aria-disabled={busy || undefined}>{busy ? 'Ligando…' : 'Ligar ao Law'}</button>
                            </form>
                        )}
        </Panel>
    );
}
