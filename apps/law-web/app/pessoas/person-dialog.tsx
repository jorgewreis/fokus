'use client';

import {
  LAW_BRAZIL_STATES,
  LAW_PERSON_DOCUMENT_TYPES,
  LAW_PERSON_LIST_MAX,
  type LawPersonDetail,
  type LawPersonDocumentType,
} from '@fokus/contracts';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';
import Button from '../action-button';
import { documentLabels, formatCpf, formatPhone, formatPostalCode } from './person-format';
import { draftOf, emptyAddress, emptyDocument, emptyEmail, emptyPhone, toRegistration, type Draft } from './person-form-model';

const failures: Record<string, string> = {
  invalid_person: 'Confira os dados informados.',
  person_cpf_taken: 'Este CPF já pertence a outra pessoa cadastrada na unidade. Busque por ela na lista.',
  person_not_found: 'Esta pessoa não está mais no cadastro da unidade. Atualize a lista.',
  permission_denied: 'Seu perfil não permite alterar o cadastro de pessoas.',
};

export type PersonDialogTarget = { mode: 'create' } | { mode: 'open'; personId: string };

/**
 * Ficha da pessoa (REI-701): dados pessoais, documentos, endereços, telefones e e-mails. Quem só lê vê a ficha sem
 * edição. O papel da pessoa (réu, vítima…) não fica aqui: é definido no vínculo com cada processo.
 */
export function PersonDialog({ target, canManage, onCancel, onSaved }: {
  target: PersonDialogTarget;
  canManage: boolean;
  onCancel: () => void;
  onSaved: (person: LawPersonDetail, created: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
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
    <dialog ref={dialog} className="task-panel people-dialog" aria-label={title} onCancel={(event) => { event.preventDefault(); onCancel(); }}>
      {loaded.status === 'loading' && <div className="people-dialog__state"><h2>{title}</h2><p className="panel-note" role="status">Carregando a ficha…</p></div>}
      {loaded.status === 'failed' && (
        <div className="people-dialog__state">
          <h2>{title}</h2>
          <p className="panel-error" role="alert">Não foi possível abrir a ficha. Tente de novo em instantes.</p>
          <div className="panel-actions"><Button onClick={onCancel}>Fechar</Button></div>
        </div>
      )}
      {loaded.status === 'ready' && (
        <PersonForm title={title} person={loaded.person} editable={canManage} onCancel={onCancel} onSaved={onSaved} />
      )}
    </dialog>
  );
}

function PersonForm({ title, person, editable, onCancel, onSaved }: {
  title: string;
  person: LawPersonDetail | null;
  editable: boolean;
  onCancel: () => void;
  onSaved: (person: LawPersonDetail, created: boolean) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(person));
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const today = new Date().toISOString().slice(0, 10);
  const { body, problems } = toRegistration(draft, today);
  const shown = tried ? problems : {};

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const setRow = <K extends 'documents' | 'addresses' | 'phones' | 'emails'>(key: K, index: number, patch: Partial<Draft[K][number]>) =>
    setDraft((current) => ({ ...current, [key]: current[key].map((row, at) => (at === index ? { ...row, ...patch } : row)) }));
  const addRow = <K extends 'documents' | 'addresses' | 'phones' | 'emails'>(key: K, row: Draft[K][number]) =>
    setDraft((current) => ({ ...current, [key]: [...current[key], row] }));
  const removeRow = (key: 'documents' | 'addresses' | 'phones' | 'emails', index: number) =>
    setDraft((current) => ({ ...current, [key]: current[key].filter((_, at) => at !== index) }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!editable) return;
    setTried(true);
    if (Object.keys(problems).length > 0) return;
    setSaving(true);
    setProblem(null);
    try {
      const response = person
        ? await lawSend('PATCH', `/people/${encodeURIComponent(person.id)}`, body)
        : await lawSend('POST', '/people', body);
      onSaved(((await response.json()) as { person: LawPersonDetail }).person, !person);
    } catch (failure) {
      setProblem(failure instanceof LawApiError ? failures[failure.code] ?? 'Não foi possível salvar. Tente de novo.' : 'Não foi possível salvar. Tente de novo.');
      setSaving(false);
    }
  }

  const error = (key: string) => (shown[key] ? <p className="panel-error" id={`person-${key}-error`}>{shown[key]}</p> : null);
  const invalid = (key: string) => ({ 'aria-invalid': Boolean(shown[key]), 'aria-describedby': shown[key] ? `person-${key}-error` : undefined });

  return (
    <form onSubmit={(event) => void submit(event)} noValidate>
      <h2>{title}</h2>
      <p className="panel-note">Dados da própria pessoa. O papel em cada processo (réu, vítima, testemunha…) é definido no vínculo com o processo.</p>
      <fieldset className="people-form" disabled={!editable || saving}>
        <Section title="Dados pessoais">
          <label>Nome completo
            <input type="text" value={draft.fullName} maxLength={255} autoFocus={editable} {...invalid('fullName')}
              onChange={(event) => set('fullName', event.target.value)} />
          </label>
          {error('fullName')}
          <div className="people-form__row">
            <label>Data de nascimento
              <input type="date" value={draft.birthDate} max={today} {...invalid('birthDate')} onChange={(event) => set('birthDate', event.target.value)} />
            </label>
            <label>Naturalidade
              <input type="text" value={draft.birthplace} maxLength={120} placeholder="Cidade/UF" onChange={(event) => set('birthplace', event.target.value)} />
            </label>
          </div>
          {error('birthDate')}
        </Section>

        <Section title="Documentos" empty="Nenhum documento informado." count={draft.documents.length}
          add={editable && draft.documents.length < LAW_PERSON_LIST_MAX ? () => addRow('documents', emptyDocument()) : undefined} addLabel="Adicionar documento">
          {draft.documents.map((document, index) => (
            <div key={index} className="people-form__item" role="group" aria-label={`Documento ${index + 1}`}>
              <div className="people-form__row people-form__row--document">
                <label>Tipo
                  <select value={document.type} onChange={(event) => {
                    const type = event.target.value as LawPersonDocumentType;
                    setRow('documents', index, { type, number: type === 'cpf' ? formatCpf(document.number) : document.number });
                  }}>
                    {LAW_PERSON_DOCUMENT_TYPES.map((type) => <option key={type} value={type}>{documentLabels[type]}</option>)}
                  </select>
                </label>
                <label>Número
                  <input type="text" value={document.number} maxLength={40} inputMode={document.type === 'cpf' ? 'numeric' : undefined}
                    placeholder={document.type === 'cpf' ? '000.000.000-00' : undefined} {...invalid(`documents.${index}`)}
                    onChange={(event) => setRow('documents', index, { number: document.type === 'cpf' ? formatCpf(event.target.value) : event.target.value })} />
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
