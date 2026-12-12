'use client';

import { LAW_PROCESS_PERSON_ROLES, LAW_PROCESS_PERSON_ROLE_LABELS, type LawPerson, type LawProcessPeople, type LawProcessPerson, type LawProcessPersonRole } from '@fokus/contracts';
import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';
import { FloatingMenu } from '../floating-menu';
import { defendantIdentityLabel } from './labels';

type View = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; data: LawProcessPeople };

const failures: Record<string, string> = {
  person_already_linked: 'Esta pessoa já está vinculada a este processo. Cada pessoa tem um só papel por processo.',
  fiscal_document_required: 'Esta pessoa não tem CPF nem CNPJ no cadastro. Informe a identificação provisória.',
  defendant_underage: 'Réu precisa ser maior de 18 anos. Esta pessoa é menor de idade pela data de nascimento do cadastro.',
  person_not_found: 'A pessoa não existe mais no cadastro. Atualize a busca.',
  link_not_found: 'Esta pessoa não está mais vinculada ao processo. A lista foi atualizada.',
  module_not_in_plan: 'O adicional Réus não está ativo na assinatura da unidade.',
  permission_denied: 'Seu perfil não permite alterar as pessoas do processo.',
};
const failureText = (failure: unknown, fallback: string) => (failure instanceof LawApiError ? failures[failure.code] ?? fallback : fallback);

const identityOf = (person: LawProcessPerson) => (person.hasTaxId
  ? (person.nature === 'legal' ? 'CNPJ cadastrado' : 'CPF cadastrado')
  : `Provisório: ${person.provisionalId ?? '—'}`);

/** "x pessoas cadastradas", no singular quando há uma só. */
export const peopleCountText = (count: number) => (count === 0 ? 'Nenhuma pessoa cadastrada'
  : count === 1 ? '1 pessoa cadastrada' : `${count} pessoas cadastradas`);

/** Janela sobre o card (Vincular pessoa, Alterar papel): erro dentro da janela e botões de mesma altura no rodapé. */
function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="pd-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="pd-modal" role="dialog" aria-modal="true" aria-label={title}
        onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
        <h3>{title}</h3>
        {children}
      </div>
    </div>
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
  const [view, setView] = useState<View>({ status: 'loading' });
  const [error, setError] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const [changing, setChanging] = useState<LawProcessPerson | null>(null);

  const show = useCallback((data: LawProcessPeople) => { setView({ status: 'ready', data }); onCount?.(data.people.length); }, [onCount]);
  const load = useCallback(async () => {
    try { show(await lawGet<LawProcessPeople>(path)); } catch { setView((current) => (current.status === 'ready' ? current : { status: 'failed' })); }
  }, [path, show]);
  useEffect(() => {
    let live = true;
    lawGet<LawProcessPeople>(path).then((data) => { if (live) show(data); }).catch(() => { if (live) setView({ status: 'failed' }); });
    return () => { live = false; };
  }, [path, show]);

  const defendantsEnabled = view.status === 'ready' ? view.data.defendantsEnabled : true;
  const roles = LAW_PROCESS_PERSON_ROLES.filter((item) => item !== 'defendant' || defendantsEnabled);
  const people = view.status === 'ready' ? view.data.people : [];

  const unlink = async (person: LawProcessPerson) => {
    setError(null);
    try { await lawSend('DELETE', `${path}/${encodeURIComponent(person.personId)}`); await load(); } catch { setError('Não foi possível remover a pessoa do processo.'); }
  };

  return (
    <section aria-label="Pessoas do processo" className="pd-people">
      <div className="pd-bar">
        <span className="pd-count">{view.status === 'ready' ? peopleCountText(people.length) : view.status === 'loading' ? 'Carregando as pessoas…' : 'Não foi possível carregar as pessoas do processo.'}</span>
        {canLink && view.status === 'ready' && (
          <button type="button" className="fs-btn fs-btn-primary" onClick={() => { setError(null); setLinking(true); }}>Vincular pessoa</button>
        )}
      </div>
      {people.length > 0 && (
        <table className="pd-table">
          <thead><tr><th>Pessoa</th><th>Papel</th><th>Documento</th>{canLink && <th aria-label="Ações" />}</tr></thead>
          <tbody>
            {people.map((person) => (
              <tr key={person.personId}>
                <td className="pd-name">{person.fullName}</td>
                <td className="pd-role">{LAW_PROCESS_PERSON_ROLE_LABELS[person.role]}</td>
                <td className="pd-doc">{identityOf(person)}</td>
                {canLink && (
                  <td className="pd-menu-cell">
                    <FloatingMenu label={`Ações de ${person.fullName}`} triggerClassName="pd-dots" triggerContent={<span aria-hidden="true">···</span>}
                      menuClassName="pd-row-menu" menuWidth={190}>
                      {({ close }) => (
                        <ul>
                          <li><button type="button" role="menuitem" onClick={() => { close(); setError(null); setChanging(person); }}>Alterar papel</button></li>
                          <li><button type="button" role="menuitem" className="pd-danger" onClick={() => { close(); void unlink(person); }}>Remover do processo</button></li>
                        </ul>
                      )}
                    </FloatingMenu>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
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
      {linking && (
        <LinkPersonDialog path={path} roles={roles} canRegister={canRegister}
          onClose={() => setLinking(false)} onLinked={async () => { setLinking(false); await load(); }} />
      )}
      {changing && (
        <ChangeRoleDialog path={path} person={changing} roles={roles}
          onClose={() => setChanging(null)} onChanged={async () => { setChanging(null); await load(); }} />
      )}
    </section>
  );
}

function LinkPersonDialog({ path, roles, canRegister, onClose, onLinked }: {
  path: string;
  roles: LawProcessPersonRole[];
  canRegister: boolean;
  onClose: () => void;
  onLinked: () => Promise<void>;
}) {
  const [search, setSearch] = useState('');
  const [found, setFound] = useState<LawPerson[]>([]);
  const [person, setPerson] = useState<LawPerson | null>(null);
  const [role, setRole] = useState<LawProcessPersonRole>('victim');
  const [provisional, setProvisional] = useState(false);
  const [provisionalId, setProvisionalId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const text = search.trim();
    if (text.length < 2) return undefined;
    let live = true;
    const timer = setTimeout(() => {
      lawGet<{ people: LawPerson[] }>(`/people?q=${encodeURIComponent(text)}`).then((result) => { if (live) setFound(result.people); }).catch(() => { if (live) setFound([]); });
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [search]);

  const searching = search.trim().length >= 2 && person === null;
  const results = searching ? found : [];
  const ready = person !== null && (!provisional || provisionalId.trim().length > 0);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || saving || !person) return;
    setSaving(true);
    setError(null);
    try {
      await lawSend('POST', path, { personId: person.id, role, provisionalId: provisional ? provisionalId.trim() : null });
      await onLinked();
    } catch (failure) {
      if (failure instanceof LawApiError && failure.code === 'fiscal_document_required') setProvisional(true);
      setError(failureText(failure, 'Não foi possível vincular a pessoa.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title="Vincular pessoa" onClose={onClose}>
      <form className="pd-modal-form" aria-label="Vincular pessoa" onSubmit={(event) => void submit(event)}>
        <label>Buscar pessoa no cadastro
          <input type="search" autoFocus value={person ? person.fullName : search} placeholder="Nome ou razão social"
            onChange={(event) => { setSearch(event.target.value); setPerson(null); setError(null); }} />
        </label>
        {results.length > 0 && (
          <ul className="pd-results" aria-label="Pessoas encontradas">
            {results.map((entry) => (
              <li key={entry.id}>
                <button type="button" onClick={() => { setPerson(entry); setError(null); }}>
                  <strong>{entry.fullName}</strong>
                  <span>{entry.nature === 'legal' ? 'Pessoa jurídica' : 'Pessoa física'}{entry.birthDate && entry.nature !== 'legal' ? ` · nascida em ${entry.birthDate.split('-').reverse().join('/')}` : ''}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {searching && results.length === 0 && (
          <p className="pd-help">Ninguém com esse nome no cadastro.{canRegister && <> <Link href="/pessoas/lista?nova=pessoa">Cadastrar pessoa</Link></>}</p>
        )}
        <div className="pd-modal-row">
          <label>Papel no processo
            <select value={role} onChange={(event) => setRole(event.target.value as LawProcessPersonRole)}>
              {roles.map((item) => <option key={item} value={item}>{LAW_PROCESS_PERSON_ROLE_LABELS[item]}</option>)}
            </select>
          </label>
          <label className="pd-check">
            <input type="checkbox" checked={provisional} aria-label="Documento provisório"
              onChange={(event) => { setProvisional(event.target.checked); if (!event.target.checked) setProvisionalId(''); }} />
            Documento provisório
          </label>
        </div>
        {provisional && (
          <label>Identificação provisória
            <input type="text" maxLength={80} value={provisionalId} aria-label="Identificação provisória" placeholder="RG, certidão, observação…" onChange={(event) => setProvisionalId(event.target.value)} />
          </label>
        )}
        <p className="pd-help">A pessoa precisa ter CPF ou CNPJ no cadastro. Sem eles, use a identificação provisória. Cada pessoa tem um só papel por processo.</p>
        {error && <p className="pd-error" role="alert">{error}</p>}
        <div className="pd-modal-actions">
          <button type="button" className="fs-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="fs-btn fs-btn-primary" disabled={!ready || saving}>Vincular pessoa</button>
        </div>
      </form>
    </Modal>
  );
}

function ChangeRoleDialog({ path, person, roles, onClose, onChanged }: {
  path: string;
  person: LawProcessPerson;
  roles: LawProcessPersonRole[];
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
            {options.map((item) => <option key={item} value={item}>{LAW_PROCESS_PERSON_ROLE_LABELS[item]}</option>)}
          </select>
        </label>
        {error && <p className="pd-error" role="alert">{error}</p>}
        <div className="pd-modal-actions">
          <button type="button" className="fs-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="fs-btn fs-btn-primary" disabled={saving}>Salvar</button>
        </div>
      </form>
    </Modal>
  );
}
