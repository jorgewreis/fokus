'use client';

import { LAW_PROCESS_PERSON_ROLES, LAW_PROCESS_PERSON_ROLE_LABELS, type LawPerson, type LawProcessPeople, type LawProcessPerson, type LawProcessPersonRole } from '@fokus/contracts';
import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';
import { defendantIdentityLabel } from './labels';

type View = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; data: LawProcessPeople };

const failures: Record<string, string> = {
  person_already_linked: 'Esta pessoa já está vinculada a este processo. Cada pessoa tem um só papel por processo.',
  fiscal_document_required: 'Esta pessoa não tem CPF nem CNPJ no cadastro. Informe a identificação provisória.',
  defendant_underage: 'Réu precisa ser maior de 18 anos. Esta pessoa é menor de idade pela data de nascimento do cadastro.',
  defendant_age_unknown: 'Para vincular como réu, a pessoa física precisa ter a data de nascimento no cadastro.',
  person_not_found: 'A pessoa não existe mais no cadastro. Atualize a busca.',
  module_not_in_plan: 'O adicional Réus não está ativo na assinatura da unidade.',
  permission_denied: 'Seu perfil não permite vincular pessoas ao processo.',
};

const identityOf = (person: LawProcessPerson) => (person.hasTaxId
  ? (person.nature === 'legal' ? 'CNPJ cadastrado' : 'CPF cadastrado')
  : `Provisório: ${person.provisionalId ?? '—'}`);

/**
 * Pessoas do processo (REI-707): réu, vítima, testemunhas, defensores, promotor, assistente e terceiro interessado.
 * Cada pessoa vem do cadastro de Pessoas e tem um só papel no processo. Réus do cadastro anterior aparecem à parte.
 */
export function ProcessPeopleBlock({ cnj, canLink, canRegister }: { cnj: string; canLink: boolean; canRegister: boolean }) {
  const path = `/processes/${encodeURIComponent(cnj)}/people`;
  const [view, setView] = useState<View>({ status: 'loading' });
  const [search, setSearch] = useState('');
  const [found, setFound] = useState<LawPerson[]>([]);
  const [personId, setPersonId] = useState('');
  const [role, setRole] = useState<LawProcessPersonRole>('victim');
  const [provisional, setProvisional] = useState(false);
  const [provisionalId, setProvisionalId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setView({ status: 'ready', data: await lawGet<LawProcessPeople>(path) }); } catch { setView((current) => (current.status === 'ready' ? current : { status: 'failed' })); }
  }, [path]);
  useEffect(() => {
    let live = true;
    lawGet<LawProcessPeople>(path).then((data) => { if (live) setView({ status: 'ready', data }); }).catch(() => { if (live) setView({ status: 'failed' }); });
    return () => { live = false; };
  }, [path]);
  useEffect(() => {
    const text = search.trim();
    if (!canLink || text.length < 2) return undefined;
    let live = true;
    const timer = setTimeout(() => {
      lawGet<{ people: LawPerson[] }>(`/people?q=${encodeURIComponent(text)}`).then((result) => { if (live) setFound(result.people); }).catch(() => { if (live) setFound([]); });
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [search, canLink]);

  const results = canLink && search.trim().length >= 2 ? found : [];
  const defendantsEnabled = view.status === 'ready' ? view.data.defendantsEnabled : true;
  const roles = LAW_PROCESS_PERSON_ROLES.filter((item) => item !== 'defendant' || defendantsEnabled);
  const ready = personId !== '' && (!provisional || provisionalId.trim().length > 0);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    setError(null);
    try {
      await lawSend('POST', path, { personId, role, provisionalId: provisional ? provisionalId.trim() : null });
      setPersonId(''); setSearch(''); setProvisional(false); setProvisionalId('');
      await load();
    } catch (failure) {
      if (failure instanceof LawApiError && failure.code === 'fiscal_document_required') setProvisional(true);
      setError(failure instanceof LawApiError ? failures[failure.code] ?? 'Não foi possível vincular a pessoa.' : 'Não foi possível vincular a pessoa.');
    }
  };
  const unlink = async (person: LawProcessPerson) => {
    setError(null);
    try { await lawSend('DELETE', `${path}/${encodeURIComponent(person.personId)}`); await load(); } catch { setError('Não foi possível desvincular a pessoa.'); }
  };

  return (
    <section aria-label="Pessoas do processo">
      <h3>Pessoas do processo</h3>
      {view.status === 'loading' && <p className="panel-note" role="status">Carregando as pessoas…</p>}
      {view.status === 'failed' && <p className="panel-note" role="status">Não foi possível carregar as pessoas do processo.</p>}
      {view.status === 'ready' && view.data.people.length === 0 && view.data.formerDefendants.length === 0 && <p className="panel-note">Nenhuma pessoa vinculada ao processo.</p>}
      {view.status === 'ready' && view.data.people.length > 0 && (
        <ul className="processes-defendants">
          {view.data.people.map((person) => (
            <li key={person.personId}>
              <span className="processes-cpf">{LAW_PROCESS_PERSON_ROLE_LABELS[person.role]}</span>
              <span>{person.fullName} <small>· {identityOf(person)}</small></span>
              {canLink && <button type="button" className="fs-btn" aria-label={`Desvincular ${person.fullName}`} onClick={() => void unlink(person)}>Desvincular</button>}
            </li>
          ))}
        </ul>
      )}
      {view.status === 'ready' && view.data.formerDefendants.length > 0 && (
        <>
          <h4>Réus do cadastro anterior</h4>
          <ul className="processes-defendants">
            {view.data.formerDefendants.map((defendant) => (
              <li key={defendant.id}><span className="processes-cpf">{defendantIdentityLabel(defendant)}</span><span>{defendant.fullName}</span></li>
            ))}
          </ul>
        </>
      )}
      {canLink && (
        <form className="processes-form" onSubmit={(event) => void submit(event)} aria-label="Vincular pessoa" style={{ border: 0, padding: 0 }}>
          <label>Buscar pessoa no cadastro
            <input type="search" value={search} placeholder="Nome ou razão social" onChange={(event) => { setSearch(event.target.value); setPersonId(''); }} />
          </label>
          {results.length > 0 && (
            <label>Pessoa
              <select value={personId} onChange={(event) => setPersonId(event.target.value)}>
                <option value="">Escolha uma pessoa</option>
                {results.map((person) => <option key={person.id} value={person.id}>{person.fullName}</option>)}
              </select>
            </label>
          )}
          {search.trim().length >= 2 && results.length === 0 && (
            <span className="processes-help">Ninguém com esse nome no cadastro.{canRegister && <> <Link href="/pessoas/lista?nova=pessoa">Cadastrar pessoa</Link></>}</span>
          )}
          <label>Papel no processo
            <select value={role} onChange={(event) => setRole(event.target.value as LawProcessPersonRole)}>
              {roles.map((item) => <option key={item} value={item}>{LAW_PROCESS_PERSON_ROLE_LABELS[item]}</option>)}
            </select>
          </label>
          <label className="processes-check">
            <input type="checkbox" checked={provisional} aria-label="Documento provisório"
              onChange={(event) => { setProvisional(event.target.checked); if (!event.target.checked) setProvisionalId(''); }} />
            Documento provisório
          </label>
          {provisional && (
            <label>Identificação provisória
              <input type="text" maxLength={80} value={provisionalId} aria-label="Identificação provisória" placeholder="RG, certidão, observação…" onChange={(event) => setProvisionalId(event.target.value)} />
            </label>
          )}
          {error && <span className="processes-error" role="alert">{error}</span>}
          <div className="processes-actions"><button type="submit" className="fs-btn fs-btn-primary" disabled={!ready}>Vincular pessoa</button></div>
          <p className="processes-help">A pessoa precisa ter CPF ou CNPJ no cadastro. Sem eles, use a identificação provisória. Cada pessoa tem um só papel por processo.</p>
        </form>
      )}
    </section>
  );
}
