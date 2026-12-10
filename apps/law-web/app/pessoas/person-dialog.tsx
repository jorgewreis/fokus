'use client';

import {
  LAW_BRAZIL_STATES,
  LAW_PERSON_DOCUMENT_TYPES_BY_NATURE,
  LAW_PERSON_LIST_MAX,
  LAW_PERSON_NATURES,
  type LawPerson,
  type LawPersonDetail,
  type LawPersonDocumentType,
} from '@fokus/contracts';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';
import Button from '../action-button';
import { documentLabels, formatDocumentNumber, formatPhone, formatPostalCode } from './person-format';
import {
  draftOf, emptyAddress, emptyCompany, emptyDocument, emptyEmail, emptyPhone, natureText, toRegistration, withNature,
  type Draft, type DraftList,
} from './person-form-model';

const failures: Record<string, string> = {
  invalid_person: 'Confira os dados informados.',
  invalid_company: 'Uma das pessoas jurídicas escolhidas não está mais no cadastro da unidade. Atualize a ficha.',
  person_tax_id_taken: 'Este CPF ou CNPJ já pertence a outra pessoa cadastrada na unidade. Busque por ela na lista.',
  person_not_found: 'Esta pessoa não está mais no cadastro da unidade. Atualize a lista.',
  permission_denied: 'Seu perfil não permite alterar o cadastro de pessoas.',
};

export type PersonDialogTarget = { mode: 'create' } | { mode: 'open'; personId: string };

/**
 * Ficha da pessoa física ou jurídica (REI-701): dados, documentos, endereços, telefones, e-mails e, na física, os
 * vínculos com pessoas jurídicas. Quem só lê vê a ficha sem edição. O papel da pessoa (réu, vítima…) não fica aqui: é
 * definido no vínculo com cada processo. Enquanto salva, a ficha não fecha (nem pelo Esc), para que a resposta não
 * caia numa ficha aberta depois.
 */
export function PersonDialog({ target, canManage, onCancel, onSaved }: {
  target: PersonDialogTarget;
  canManage: boolean;
  onCancel: () => void;
  onSaved: (person: LawPersonDetail, created: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const busy = useRef(false);
  const [loaded, setLoaded] = useState<{ status: 'loading' } | { status: 'failed' } | { status: 'ready'; person: LawPersonDetail | null }>(
    target.mode === 'create' ? { status: 'ready', person: null } : { status: 'loading' },
  );
  useEffect(() => { const element = dialog.current; if (element && !element.open) element.showModal(); }, []);
  useEffect(() => {
    if (target.mode !== 'open') return;
    let live = true;
    lawGet<{ person: LawPersonDetail }>(`/people/${encodeURIComponent(target.personId)}`)
      .then((result) => { if (live) setLoaded({ status: 'ready', person: result.person }); })
      .catch(() => { if (live) setLoaded({ status: 'failed' }); });
    return () => { live = false; };
  }, [target]);

  const title = target.mode === 'create' ? 'Cadastrar pessoa' : canManage ? 'Editar pessoa' : 'Ficha da pessoa';
  return (
    <dialog ref={dialog} className="task-panel people-dialog" aria-label={title} onCancel={(event) => { event.preventDefault(); if (!busy.current) onCancel(); }}>
      {loaded.status === 'loading' && <div className="people-dialog__state"><h2>{title}</h2><p className="panel-note" role="status">Carregando a ficha…</p></div>}
      {loaded.status === 'failed' && (
        <div className="people-dialog__state">
          <h2>{title}</h2>
          <p className="panel-error" role="alert">Não foi possível abrir a ficha. Tente de novo em instantes.</p>
          <div className="panel-actions"><Button onClick={onCancel}>Fechar</Button></div>
        </div>
      )}
      {loaded.status === 'ready' && (
        <PersonForm title={title} person={loaded.person} editable={canManage} onCancel={onCancel} onSaved={onSaved}
          onBusy={(value) => { busy.current = value; }} />
      )}
    </dialog>
  );
}

function PersonForm({ title, person, editable, onCancel, onSaved, onBusy }: {
  title: string;
  person: LawPersonDetail | null;
  editable: boolean;
  onCancel: () => void;
  onSaved: (person: LawPersonDetail, created: boolean) => void;
  onBusy: (busy: boolean) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(person));
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const today = new Date().toISOString().slice(0, 10);
  const { body, problems } = toRegistration(draft, today, !person);
  const shown = tried ? problems : {};
  const legal = draft.nature === 'legal';
  const text = natureText[draft.nature];
  const [companyQuery, setCompanyQuery] = useState('');
  const companies = useCompanies(editable && !legal, companyQuery, person);
  const companyOptions = companyChoices(companies, draft.companies.map((company) => company.companyId));

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const setRow = <K extends DraftList>(key: K, index: number, patch: Partial<Draft[K][number]>) =>
    setDraft((current) => ({ ...current, [key]: current[key].map((row, at) => (at === index ? { ...row, ...patch } : row)) }));
  const addRow = <K extends DraftList>(key: K, row: Draft[K][number]) =>
    setDraft((current) => ({ ...current, [key]: [...current[key], row] }));
  const removeRow = (key: DraftList, index: number) =>
    setDraft((current) => ({ ...current, [key]: current[key].filter((_, at) => at !== index) }));
  const busy = (value: boolean) => { setSaving(value); onBusy(value); };

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!editable || saving) return;
    setTried(true);
    if (Object.keys(problems).length > 0) return;
    busy(true);
    setProblem(null);
    try {
      const response = person
        ? await lawSend('PATCH', `/people/${encodeURIComponent(person.id)}`, body)
        : await lawSend('POST', '/people', body);
      const saved = ((await response.json()) as { person: LawPersonDetail }).person;
      onBusy(false);
      onSaved(saved, !person);
    } catch (failure) {
      setProblem(failure instanceof LawApiError ? failures[failure.code] ?? 'Não foi possível salvar. Tente de novo.' : 'Não foi possível salvar. Tente de novo.');
      busy(false);
    }
  }

  const error = (key: string) => (shown[key] ? <p className="panel-error" id={`person-${key}-error`}>{shown[key]}</p> : null);
  const invalid = (key: string) => ({ 'aria-invalid': Boolean(shown[key]), 'aria-describedby': shown[key] ? `person-${key}-error` : undefined });

  return (
    <form onSubmit={(event) => void submit(event)} noValidate>
      <h2>{title}</h2>
      <p className="panel-note">Dados da própria pessoa. O papel em cada processo (réu, vítima, testemunha…) é definido no vínculo com o processo.</p>
      <fieldset className="people-form" disabled={!editable || saving}>
        {person ? (
          <p className="people-form__nature">{text.label}</p>
        ) : (
          <div className="people-form__natures" role="radiogroup" aria-label="Natureza">
            {LAW_PERSON_NATURES.map((nature) => (
              <label key={nature} className="people-form__nature-option">
                <input type="radio" name="person-nature" value={nature} checked={draft.nature === nature}
                  onChange={() => setDraft((current) => withNature(current, nature))} />
                {natureText[nature].label}
              </label>
            ))}
          </div>
        )}
        <Section title={text.section}>
          <label>{text.name}
            <input type="text" value={draft.fullName} maxLength={255} autoFocus={editable} {...invalid('fullName')}
              onChange={(event) => set('fullName', event.target.value)} />
          </label>
          {error('fullName')}
          <div className="people-form__row">
            {legal && (
              <label>Nome fantasia
                <input type="text" value={draft.tradeName} maxLength={255} onChange={(event) => set('tradeName', event.target.value)} />
              </label>
            )}
            <label>{text.date}
              <input type="date" value={draft.birthDate} max={today} {...invalid('birthDate')} onChange={(event) => set('birthDate', event.target.value)} />
            </label>
            {!legal && (
              <label>Naturalidade
                <input type="text" value={draft.birthplace} maxLength={120} placeholder="Cidade/UF" onChange={(event) => set('birthplace', event.target.value)} />
              </label>
            )}
          </div>
          {error('birthDate')}
        </Section>

        <Section title="Documentos" empty="Nenhum documento informado." count={draft.documents.length}
          add={editable && draft.documents.length < LAW_PERSON_LIST_MAX ? () => addRow('documents', emptyDocument(draft.nature)) : undefined} addLabel="Adicionar documento">
          {draft.documents.map((document, index) => (
            <div key={index} className="people-form__item" role="group" aria-label={`Documento ${index + 1}`}>
              <div className="people-form__row people-form__row--document">
                <label>Tipo
                  <select value={document.type} onChange={(event) => {
                    const type = event.target.value as LawPersonDocumentType;
                    setRow('documents', index, { type, number: formatDocumentNumber(type, document.number) });
                  }}>
                    {LAW_PERSON_DOCUMENT_TYPES_BY_NATURE[draft.nature].map((type) => <option key={type} value={type}>{documentLabels[type]}</option>)}
                  </select>
                </label>
                <label>Número
                  <input type="text" value={document.number} maxLength={40}
                    inputMode={document.type === 'cpf' || document.type === 'cnpj' ? 'numeric' : undefined}
                    placeholder={placeholders[document.type]} {...invalid(`documents.${index}`)}
                    onChange={(event) => setRow('documents', index, { number: formatDocumentNumber(document.type, event.target.value) })} />
                </label>
                <label>Órgão emissor
                  <input type="text" value={document.issuer} maxLength={60} placeholder="SSP/BA" onChange={(event) => setRow('documents', index, { issuer: event.target.value })} />
                </label>
              </div>
              {error(`documents.${index}`)}
              {editable && <RemoveButton label={`Remover documento ${index + 1}`} onClick={() => removeRow('documents', index)} />}
            </div>
          ))}
        </Section>

        <Section title="Endereços" empty="Nenhum endereço informado." count={draft.addresses.length}
          add={editable && draft.addresses.length < LAW_PERSON_LIST_MAX ? () => addRow('addresses', emptyAddress()) : undefined} addLabel="Adicionar endereço">
          {draft.addresses.map((address, index) => (
            <div key={index} className="people-form__item" role="group" aria-label={`Endereço ${index + 1}`}>
              <div className="people-form__row people-form__row--street">
                <label>Logradouro<input type="text" value={address.street} maxLength={200} {...invalid(`addresses.${index}`)}
                  onChange={(event) => setRow('addresses', index, { street: event.target.value })} /></label>
                <label>Número<input type="text" value={address.number} maxLength={20} onChange={(event) => setRow('addresses', index, { number: event.target.value })} /></label>
              </div>
              <div className="people-form__row">
                <label>Complemento<input type="text" value={address.complement} maxLength={120} onChange={(event) => setRow('addresses', index, { complement: event.target.value })} /></label>
                <label>Bairro<input type="text" value={address.district} maxLength={120} onChange={(event) => setRow('addresses', index, { district: event.target.value })} /></label>
              </div>
              <div className="people-form__row people-form__row--city">
                <label>Cidade<input type="text" value={address.city} maxLength={120} onChange={(event) => setRow('addresses', index, { city: event.target.value })} /></label>
                <label>UF
                  <select value={address.state} onChange={(event) => setRow('addresses', index, { state: event.target.value })}>
                    {LAW_BRAZIL_STATES.map((state) => <option key={state} value={state}>{state}</option>)}
                  </select>
                </label>
                <label>CEP<input type="text" inputMode="numeric" value={address.postalCode} placeholder="00000-000"
                  onChange={(event) => setRow('addresses', index, { postalCode: formatPostalCode(event.target.value) })} /></label>
              </div>
              {error(`addresses.${index}`)}
              {editable && <RemoveButton label={`Remover endereço ${index + 1}`} onClick={() => removeRow('addresses', index)} />}
            </div>
          ))}
        </Section>

        <Section title="Telefones" empty="Nenhum telefone informado." count={draft.phones.length}
          add={editable && draft.phones.length < LAW_PERSON_LIST_MAX ? () => addRow('phones', emptyPhone()) : undefined} addLabel="Adicionar telefone">
          {draft.phones.map((phone, index) => (
            <div key={index} className="people-form__item" role="group" aria-label={`Telefone ${index + 1}`}>
              <div className="people-form__row">
                <label>Telefone<input type="tel" value={phone.number} placeholder="(73) 99999-0000" {...invalid(`phones.${index}`)}
                  onChange={(event) => setRow('phones', index, { number: formatPhone(event.target.value) })} /></label>
                <label>Descrição<input type="text" value={phone.label} maxLength={40} placeholder="Celular, WhatsApp, recado…"
                  onChange={(event) => setRow('phones', index, { label: event.target.value })} /></label>
              </div>
              {error(`phones.${index}`)}
              {editable && <RemoveButton label={`Remover telefone ${index + 1}`} onClick={() => removeRow('phones', index)} />}
            </div>
          ))}
        </Section>

        <Section title="E-mails" empty="Nenhum e-mail informado." count={draft.emails.length}
          add={editable && draft.emails.length < LAW_PERSON_LIST_MAX ? () => addRow('emails', emptyEmail()) : undefined} addLabel="Adicionar e-mail">
          {draft.emails.map((email, index) => (
            <div key={index} className="people-form__item" role="group" aria-label={`E-mail ${index + 1}`}>
              <label>E-mail<input type="email" value={email.address} maxLength={254} {...invalid(`emails.${index}`)}
                onChange={(event) => setRow('emails', index, { address: event.target.value })} /></label>
              {error(`emails.${index}`)}
              {editable && <RemoveButton label={`Remover e-mail ${index + 1}`} onClick={() => removeRow('emails', index)} />}
            </div>
          ))}
        </Section>

        {!legal && (
          <Section title="Pessoas jurídicas vinculadas" empty="Nenhuma pessoa jurídica vinculada." count={draft.companies.length}
            add={editable && draft.companies.length < LAW_PERSON_LIST_MAX && (companyOptions.length > 0 || companyQuery) ? () => addRow('companies', emptyCompany()) : undefined}
            addLabel="Vincular pessoa jurídica">
            {editable && (companies.list.length > 0 || companyQuery) && (
              <label>Buscar pessoa jurídica
                <input type="search" value={companyQuery} maxLength={255} placeholder="Razão social ou nome fantasia"
                  onChange={(event) => setCompanyQuery(event.target.value)} />
              </label>
            )}
            {editable && companies.status === 'failed' && <p className="panel-error">Não foi possível carregar as pessoas jurídicas da unidade.</p>}
            {editable && companies.status === 'ready' && companies.list.length === 0 && (
              <p className="panel-note">{companyQuery.trim()
                ? 'Nenhuma pessoa jurídica encontrada com essa busca.'
                : 'Cadastre primeiro a pessoa jurídica para vinculá-la aqui.'}</p>
            )}
            {editable && companies.list.length >= COMPANY_LIMIT && (
              <p className="panel-note">Mostrando as primeiras {COMPANY_LIMIT} pessoas jurídicas. Busque pelo nome para encontrar as demais.</p>
            )}
            {draft.companies.map((company, index) => (
              <div key={index} className="people-form__item" role="group" aria-label={`Vínculo ${index + 1}`}>
                <div className="people-form__row">
                  <label>Pessoa jurídica
                    <select value={company.companyId} {...invalid(`companies.${index}`)}
                      onChange={(event) => setRow('companies', index, { companyId: event.target.value })}>
                      <option value="">Escolha…</option>
                      {companyOptions.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                    </select>
                  </label>
                  <label>Função
                    <input type="text" value={company.role} maxLength={80} placeholder="Sócio, representante legal, empregado…"
                      onChange={(event) => setRow('companies', index, { role: event.target.value })} />
                  </label>
                </div>
                {error(`companies.${index}`)}
                {editable && <RemoveButton label={`Remover vínculo ${index + 1}`} onClick={() => removeRow('companies', index)} />}
              </div>
            ))}
          </Section>
        )}

        {legal && person && (
          <Section title="Pessoas físicas vinculadas" empty="Nenhuma pessoa física vinculada." count={person.members.length}>
            {person.members.length > 0 && (
              <ul className="people-form__members">
                {person.members.map((member) => (
                  <li key={member.personId}>{member.fullName}{member.role ? <span> · {member.role}</span> : null}</li>
                ))}
              </ul>
            )}
            <p className="panel-note">O vínculo é feito na ficha da pessoa física.</p>
          </Section>
        )}
      </fieldset>
      {tried && Object.keys(problems).length > 0 && <p className="panel-error" role="alert">Corrija os campos destacados antes de salvar.</p>}
      {problem && <p className="panel-error" role="alert">{problem}</p>}
      <div className="panel-actions">
        <Button appearance="subtle" onClick={onCancel} isDisabled={saving}>{editable ? 'Cancelar' : 'Fechar'}</Button>
        {editable && <Button type="submit" appearance="primary" isDisabled={saving}>{person ? 'Salvar alterações' : 'Cadastrar'}</Button>}
      </div>
    </form>
  );
}

const placeholders: Partial<Record<LawPersonDocumentType, string>> = { cpf: '000.000.000-00', cnpj: '00.000.000/0000-00' };

/** Mesmo teto da lista da API (LAW_PEOPLE_LIST_LIMIT): acima dele, o vínculo pede uma busca. */
const COMPANY_LIMIT = 200;
const companyName = (company: LawPerson) => (company.tradeName ? `${company.fullName} (${company.tradeName})` : company.fullName);

type Companies = { status: 'idle' | 'loading' | 'ready' | 'failed'; list: LawPerson[]; names: ReadonlyMap<string, string> };

/**
 * Pessoas jurídicas da unidade para o vínculo, buscadas no servidor pela razão social ou pelo nome fantasia. Os nomes
 * já vistos (e os das jurídicas já vinculadas) ficam guardados, para que a escolha feita continue legível depois de
 * uma nova busca.
 */
function useCompanies(enabled: boolean, query: string, person: LawPersonDetail | null): Companies {
  const [state, setState] = useState<{ status: Companies['status']; list: LawPerson[] }>({ status: 'idle', list: [] });
  const [names, setNames] = useState<ReadonlyMap<string, string>>(
    () => new Map((person?.companies ?? []).map((company) => [company.companyId, company.companyName])),
  );
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const search = new URLSearchParams({ nature: 'legal' });
    if (query.trim()) search.set('q', query.trim());
    const timer = window.setTimeout(() => {
      lawGet<{ people: LawPerson[] }>(`/people?${search.toString()}`)
        .then((result) => {
          if (!live) return;
          setState({ status: 'ready', list: result.people });
          setNames((current) => new Map([...current, ...result.people.map((company) => [company.id, companyName(company)] as const)]));
        })
        .catch(() => { if (live) setState({ status: 'failed', list: [] }); });
    }, query ? 250 : 0);
    return () => { live = false; window.clearTimeout(timer); };
  }, [enabled, query]);
  return { ...state, names };
}

/** Opções do vínculo: o resultado da busca e as jurídicas já escolhidas no rascunho, mesmo fora do resultado. */
function companyChoices(companies: Companies, selected: readonly string[]): Array<{ id: string; name: string }> {
  const options = new Map(companies.list.map((company) => [company.id, companyName(company)]));
  for (const id of selected) if (id && !options.has(id)) options.set(id, companies.names.get(id) ?? id);
  return [...options].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

function Section({ title, children, empty, count, add, addLabel }: {
  title: string;
  children: ReactNode;
  empty?: string;
  count?: number;
  add?: () => void;
  addLabel?: string;
}) {
  return (
    <section className="people-form__section" aria-label={title}>
      <h3>{title}</h3>
      {children}
      {count === 0 && empty && <p className="panel-note">{empty}</p>}
      {add && <button type="button" className="people-form__add" onClick={add}>+ {addLabel}</button>}
    </section>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className="people-form__remove" aria-label={label} onClick={onClick}>Remover</button>;
}
