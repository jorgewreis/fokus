'use client';

import { LAW_MATTER_ROLES, LAW_PROCESS_PERSON_ROLE_LABELS, lawRoleLabel, type LawPersonListItem, type LawProcessPeople, type LawProcessPerson, type LawProcessPersonRole, type LawRoleLabels } from '@fokus/contracts';
import { DataTable, Dialog } from '@fokus/ui';
import Link from 'next/link';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { LawApiError, lawSend } from '../../lib/law-api';
import { getLawQueryClient, invalidateLaw, lawQuery, lawQueryKey } from '../../lib/law-query';
import { todayInCourt } from '../../lib/dates';
import { peopleQuery } from '../../lib/people-search';
import { useDebouncedValue } from '../../lib/use-debounced-value';
import { FloatingMenu } from '../floating-menu';
import { defendantIdentityLabel, searchResultLine } from './labels';
import './process-people-block.css';

type View = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; data: LawProcessPeople };

const failures: Record<string, string> = {
  person_already_linked: 'Esta pessoa já está vinculada a este processo. Cada pessoa tem um só papel por processo.',
  fiscal_document_required: 'Esta pessoa não tem CPF nem CNPJ no cadastro. Marcamos “Sem documento”: toque em Vincular pessoa para confirmar.',
  defendant_underage: 'Este papel exige maior de 18 anos. Esta pessoa é menor de idade pela data de nascimento do cadastro.',
  person_not_found: 'A pessoa não existe mais no cadastro. Atualize a busca.',
  person_charged: 'Esta pessoa tem imputação em aberto. Encerre-a na aba Imputações antes de mudar o papel ou removê-la.',
  person_in_custody: 'Esta pessoa está presa por este processo. Registre o fim da prisão antes de mudar o papel ou removê-la.',
  indictment_not_allowed: 'O indiciamento só cabe no inquérito policial, para quem está na posição de investigado. Atualize a página.',
  indictment_in_future: 'A data do indiciamento não pode ser depois de hoje.',
  link_not_found: 'Esta pessoa não está mais vinculada ao processo. A lista foi atualizada.',
  module_not_in_plan: 'O adicional Réus não está ativo na assinatura da unidade.',
  permission_denied: 'Seu perfil não permite alterar as pessoas do processo.',
  role_not_offered: 'Este papel não existe na classe do processo. Atualize a página e escolha outro.',
};
const failureText = (failure: unknown, fallback: string) => (failure instanceof LawApiError ? failures[failure.code] ?? fallback : fallback);

/** Vínculo de pessoa sem CPF nem CNPJ (Jorge, 28/12/2026): basta marcar, sem justificar. É também o texto gravado no vínculo. */
const WITHOUT_DOCUMENT = 'Sem documento';

const identityOf = (person: LawProcessPerson) => (person.hasTaxId
  ? (person.nature === 'legal' ? 'CNPJ cadastrado' : 'CPF cadastrado')
  : WITHOUT_DOCUMENT);

/** A situação prisional é do réu em processo criminal: no cível, o servidor não a informa. */
const custodyShown = (person: Pick<LawProcessPerson, 'role' | 'custodySituation'>) => person.role === 'defendant' && person.custodySituation !== null;

/** Situação do réu neste processo e, se diferente, o status da pessoa. */
export const custodyText = (person: Pick<LawProcessPerson, 'detained' | 'custodySituation'>) => (person.custodySituation === 'detained' ? 'Preso'
  : person.detained ? 'Solto, preso em outro processo' : 'Solto');

/** "x pessoas cadastradas", no singular quando há uma só. */
export const peopleCountText = (count: number) => (count === 0 ? 'Nenhuma pessoa cadastrada'
  : count === 1 ? '1 pessoa cadastrada' : `${count} pessoas cadastradas`);

// Abre só a pedido: o código e o estilo dela não entram na carga inicial da ficha.
const CustodyDialog = dynamic(() => import('./custody-dialog').then((module) => module.CustodyDialog), { ssr: false });

/** Janela sobre o card (Vincular pessoa, Alterar papel): erro dentro da janela e botões de mesma altura no rodapé. */
export function Modal({ title, wide, onClose, children }: { title: string; wide?: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <Dialog placement="none" dismissOnBackdrop className={wide ? 'pd-modal pd-modal--wide' : 'pd-modal'} aria-label={title} onDismiss={onClose}>
      <h3>{title}</h3>
      {children}
    </Dialog>
  );
}

/**
 * Aba Pessoas do card do processo (REI-707): lista em tabela, menu "⋯" por linha (alterar papel, remover)
 * e a janela "Vincular pessoa". Cada pessoa vem do cadastro de Pessoas e tem um só papel no processo.
 */
export function ProcessPeopleBlock({ cnj, canLink, canRegister, onCount }: {
  cnj: string;
  canLink: boolean;
  canRegister: boolean;
  onCount?: (count: number) => void;
}) {
  const path = `/processes/${encodeURIComponent(cnj)}/people`;
  const [error, setError] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const [changing, setChanging] = useState<LawProcessPerson | null>(null);
  const [indicting, setIndicting] = useState<LawProcessPerson | null>(null);
  const [custodyOf, setCustodyOf] = useState<string | null>(null);

  const query = useQuery(lawQuery<LawProcessPeople>(path));
  // Falha é não ter o que mostrar: uma releitura que falha mantém as pessoas já carregadas.
  const view: View = query.data ? { status: 'ready', data: query.data } : query.isError ? { status: 'failed' } : { status: 'loading' };
  // Vínculo e prisão mudam as prioridades do processo: a ficha também é relida.
  const load = async () => {
    await Promise.all([invalidateLaw(path), invalidateLaw('/processes?'), getLawQueryClient().invalidateQueries({ queryKey: lawQueryKey(`/processes/${encodeURIComponent(cnj)}`), exact: true })]);
  };
  // O card do processo mostra a contagem na aba: avisa a cada resposta nova.
  const count = query.data?.people.length;
  useEffect(() => { if (count !== undefined) onCount?.(count); }, [count, onCount]);

  const defendantsEnabled = view.status === 'ready' ? view.data.defendantsEnabled : true;
  const roles = ((view.status === 'ready' && view.data.roles) || LAW_MATTER_ROLES.criminal).filter((item) => item !== 'defendant' || defendantsEnabled);
  const people = view.status === 'ready' ? view.data.people : [];
  // O nome do papel vem da classe do processo: indiciado, flagranteado, requerido, réu.
  const labels: Readonly<LawRoleLabels> = (view.status === 'ready' && view.data.roleLabels) || LAW_PROCESS_PERSON_ROLE_LABELS;

  const unlink = async (person: LawProcessPerson) => {
    setError(null);
    try { await lawSend('DELETE', `${path}/${encodeURIComponent(person.personId)}`); await load(); } catch (failure) { setError(failureText(failure, 'Não foi possível remover a pessoa do processo.')); }
  };

  return (
    <section aria-label="Pessoas do processo" className="pd-people">
      <div className="pd-bar">
        <span className="pd-count">{view.status === 'ready' ? peopleCountText(people.length) : view.status === 'loading' ? 'Carregando as pessoas…' : 'Não foi possível carregar as pessoas do processo.'}</span>
        {canLink && view.status === 'ready' && (
          <button type="button" className="fs-btn act-create" onClick={() => { setError(null); setLinking(true); }}>Vincular pessoa</button>
        )}
      </div>
      {people.length > 0 && (
        <DataTable className="pd-table" rows={people} getRowId={(person) => person.personId} hidden={[...(canLink ? [] : ['actions']), ...(people.some((person) => custodyShown(person)) ? [] : ['custody'])]}
          columns={[
            { id: 'person', header: 'Pessoa', className: 'pd-name', cell: (person) => person.fullName },
            { id: 'role', header: 'Papel', className: 'pd-role', cell: (person) => lawRoleLabel(labels, person.role, Boolean(person.indictedOn)) },
            { id: 'custody', header: 'Situação', className: 'pd-custody', cell: (person) => (!custodyShown(person) ? null : (
              <button type="button" className="pd-custody__open" data-detained={person.detained || undefined} aria-label={`Situação prisional de ${person.fullName}: ${custodyText(person)}`}
                onClick={() => { setError(null); setCustodyOf(person.personId); }}>{custodyText(person)}</button>
            )) },
            { id: 'doc', header: 'Documento', className: 'pd-doc', cell: (person) => identityOf(person) },
            { id: 'actions', header: 'Ações', hiddenHeader: true, className: 'pd-menu-cell', cell: (person) => (
              <FloatingMenu label={`Ações de ${person.fullName}`} triggerClassName="pd-dots" triggerContent={<span aria-hidden="true">···</span>}
                menuClassName="pd-row-menu" menuWidth={190}>
                {({ close }) => (
                  <ul>
                    <li><button type="button" role="menuitem" onClick={() => { close(); setError(null); setChanging(person); }}>Alterar papel</button></li>
                    {labels.indicted && person.role === 'defendant' && <li><button type="button" role="menuitem" onClick={() => { close(); setError(null); setIndicting(person); }}>{person.indictedOn ? 'Alterar indiciamento' : 'Registrar indiciamento'}</button></li>}
                    <li><button type="button" role="menuitem" className="pd-danger" onClick={() => { close(); void unlink(person); }}>Remover do processo</button></li>
                  </ul>
                )}
              </FloatingMenu>
            ) },
          ]} />
      )}
      {error && <p className="pd-error" role="alert">{error}</p>}
      {view.status === 'ready' && view.data.formerDefendants.length > 0 && (
        <div className="pd-former">
          <h4>Réus do cadastro anterior</h4>
          <ul>
            {view.data.formerDefendants.map((defendant) => (
              <li key={defendant.id}><span>{defendant.fullName}</span><span className="pd-doc">{defendantIdentityLabel(defendant)}</span></li>
            ))}
          </ul>
        </div>
      )}
      {custodyOf && <CustodyDialog path={`${path}/${encodeURIComponent(custodyOf)}/custodies`} canEdit={canLink} onClose={() => setCustodyOf(null)} onChanged={load} />}
      {linking && (
        <LinkPersonDialog path={path} roles={roles} labels={labels} canRegister={canRegister}
          onClose={() => setLinking(false)} onLinked={async () => { setLinking(false); await load(); }} />
      )}
      {indicting && (
        <IndictmentDialog path={path} person={indicting}
          onClose={() => setIndicting(null)} onChanged={async () => { setIndicting(null); await load(); }} />
      )}
      {changing && (
        <ChangeRoleDialog path={path} person={changing} roles={roles} labels={labels}
          onClose={() => setChanging(null)} onChanged={async () => { setChanging(null); await load(); }} />
      )}
    </section>
  );
}

function LinkPersonDialog({ path, roles, labels, canRegister, onClose, onLinked }: {
  path: string;
  roles: LawProcessPersonRole[];
  labels: Readonly<LawRoleLabels>;
  canRegister: boolean;
  onClose: () => void;
  onLinked: () => Promise<void>;
}) {
  const [search, setSearch] = useState('');
  const [person, setPerson] = useState<LawPersonListItem | null>(null);
  const [role, setRole] = useState<LawProcessPersonRole>(roles.includes('victim') ? 'victim' : roles[0]!);
  const [withoutDocument, setWithoutDocument] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const term = useDebouncedValue(search.trim(), 250);
  // Enquanto a nova busca não chega, os resultados anteriores ficam na lista.
  const people = useQuery({ ...peopleQuery(new URLSearchParams({ q: term })), enabled: term.length >= 2, placeholderData: keepPreviousData });
  const found = people.isError ? [] : people.data?.people ?? [];

  const searching = search.trim().length >= 2 && person === null;
  const results = searching ? found : [];
  const ready = person !== null;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || saving || !person) return;
    setSaving(true);
    setError(null);
    try {
      await lawSend('POST', path, { personId: person.id, role, provisionalId: withoutDocument ? WITHOUT_DOCUMENT : null });
      await onLinked();
    } catch (failure) {
      if (failure instanceof LawApiError && failure.code === 'fiscal_document_required') setWithoutDocument(true);
      setError(failureText(failure, 'Não foi possível vincular a pessoa.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title="Vincular pessoa" onClose={onClose}>
      <form className="pd-modal-form" aria-label="Vincular pessoa" onSubmit={(event) => void submit(event)}>
        <label>Buscar pessoa no cadastro
          <input type="search" autoFocus value={person ? person.fullName : search} placeholder="Nome, razão social, CPF ou CNPJ"
            onChange={(event) => { setSearch(event.target.value); setPerson(null); setError(null); }} />
        </label>
        {results.length > 0 && (
          <ul className="pd-results" aria-label="Pessoas encontradas">
            {results.map((entry) => (
              <li key={entry.id}>
                <button type="button" onClick={() => { setPerson(entry); setError(null); }}>
                  <strong>{entry.fullName}</strong>
                  <span>{searchResultLine(entry)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {searching && results.length === 0 && (
          <p className="pd-help">Ninguém com esse nome ou documento no cadastro.{canRegister && <> <Link href="/pessoas/lista?nova=pessoa">Cadastrar pessoa</Link></>}</p>
        )}
        <div className="pd-modal-row">
          <label>Papel no processo
            <select value={role} onChange={(event) => setRole(event.target.value as LawProcessPersonRole)}>
              {roles.map((item) => <option key={item} value={item}>{labels[item]}</option>)}
            </select>
          </label>
          <label className="pd-check">
            <input type="checkbox" checked={withoutDocument} onChange={(event) => setWithoutDocument(event.target.checked)} />
            Sem documento
          </label>
        </div>
        <p className="pd-help">A pessoa precisa ter CPF ou CNPJ no cadastro. Se não tiver, marque Sem documento. Cada pessoa tem um só papel por processo.</p>
        {error && <p className="pd-error" role="alert">{error}</p>}
        <div className="pd-modal-actions">
          <button type="button" className="fs-btn act-cancel" onClick={onClose}>Cancelar</button>
          <button type="submit" className="fs-btn act-confirm" disabled={!ready || saving}>Vincular pessoa</button>
        </div>
      </form>
    </Modal>
  );
}

function ChangeRoleDialog({ path, person, roles, labels, onClose, onChanged }: {
  path: string;
  person: LawProcessPerson;
  roles: LawProcessPersonRole[];
  labels: Readonly<LawRoleLabels>;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const [role, setRole] = useState<LawProcessPersonRole>(person.role);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const options = roles.includes(person.role) ? roles : [person.role, ...roles];
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (role === person.role) { onClose(); return; }
    setSaving(true);
    setError(null);
    try {
      await lawSend('PATCH', `${path}/${encodeURIComponent(person.personId)}`, { role });
      await onChanged();
    } catch (failure) {
      setError(failureText(failure, 'Não foi possível alterar o papel.'));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal title="Alterar papel" onClose={onClose}>
      <form className="pd-modal-form" aria-label="Alterar papel" onSubmit={(event) => void submit(event)}>
        <p className="pd-current">{person.fullName}</p>
        <label>Papel no processo
          <select autoFocus value={role} onChange={(event) => setRole(event.target.value as LawProcessPersonRole)}>
            {options.map((item) => <option key={item} value={item}>{labels[item]}</option>)}
          </select>
        </label>
        {error && <p className="pd-error" role="alert">{error}</p>}
        <div className="pd-modal-actions">
          <button type="button" className="fs-btn act-cancel" onClick={onClose}>Cancelar</button>
          <button type="submit" className="fs-btn act-confirm" disabled={saving}>Salvar</button>
        </div>
      </form>
    </Modal>
  );
}

/** Indiciamento (Jorge, 29/12/2026): no inquérito a pessoa é investigada até a unidade registrar o ato do delegado, com a data dele. */
function IndictmentDialog({ path, person, onClose, onChanged }: { path: string; person: LawProcessPerson; onClose: () => void; onChanged: () => Promise<void> }) {
  const today = todayInCourt();
  const [date, setDate] = useState(person.indictedOn ?? today);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const save = async (indictedOn: string | null) => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await lawSend('PUT', `${path}/${encodeURIComponent(person.personId)}/indictment`, { indictedOn });
      await onChanged();
    } catch (failure) {
      setError(failureText(failure, 'Não foi possível salvar o indiciamento.'));
    } finally {
      setSaving(false);
    }
  };
  const title = person.indictedOn ? 'Alterar indiciamento' : 'Registrar indiciamento';
  return (
    <Modal title={title} onClose={onClose}>
      <form className="pd-modal-form" aria-label={title} onSubmit={(event) => { event.preventDefault(); void save(date); }}>
        <p className="pd-current">{person.fullName}</p>
        <label>Data do indiciamento
          <input type="date" required autoFocus max={today} value={date} onChange={(event) => setDate(event.target.value)} />
        </label>
        <p className="pd-help">Use a data do ato do delegado. Até o registro, a pessoa aparece como Investigado.</p>
        {error && <p className="pd-error" role="alert">{error}</p>}
        <div className="pd-modal-actions">
          {person.indictedOn && <button type="button" className="fs-btn act-clear" disabled={saving} onClick={() => void save(null)}>Retirar indiciamento</button>}
          <button type="button" className="fs-btn act-cancel" onClick={onClose}>Cancelar</button>
          <button type="submit" className="fs-btn act-confirm" disabled={saving || !date}>Salvar</button>
        </div>
      </form>
    </Modal>
  );
}
