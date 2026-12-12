'use client';

import {
  LAW_BRAZIL_STATES,
  LAW_PERSON_DOCUMENT_TYPES_BY_NATURE,
  LAW_PERSON_LIST_MAX,
  LAW_PERSON_NATURES,
  LAW_PROCESS_PERSON_ROLE_LABELS,
  type LawPerson,
  type LawPersonDetail,
  type LawPersonDocumentType,
  type LawPersonProcesses,
} from '@fokus/contracts';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';
import Button from '../action-button';
import { documentLabels, formatDocumentNumber, formatPhone, formatPostalCode } from './person-format';
import {
  categoryOfNumber, checkEntry, draftOf, emptyCompany, emptyDocument, emptyEntries, ensurePrimary, isEntryBlank, natureText,
  toRegistration, withEntry, withNature, withPrimary,
  type Draft, type DraftList, type EntryList, type Entries,
} from './person-form-model';

const failures: Record<string, string> = {
  invalid_person: 'Confira os dados informados. Telefone brasileiro precisa de DDD válido (celular com 9 dígitos, fixo com 8) e a data de nascimento precisa ser anterior a hoje.',
  invalid_company: 'Uma das pessoas jurídicas escolhidas não está mais no cadastro da unidade. Atualize a ficha.',
  person_tax_id_taken: 'Este CPF ou CNPJ já pertence a outro contato da unidade. Busque por ele na lista.',
  person_not_found: 'Este contato não está mais no cadastro da unidade. Atualize a lista.',
  defendant_underage: 'Este contato está vinculado como réu em um processo e não pode constar como menor de 18 anos. Confira a data de nascimento.',
  person_has_links: 'Este contato tem vínculos (processos ou sócios) e não pode ser excluído. Remova os vínculos primeiro.',
  permission_denied: 'Seu perfil não permite alterar contatos.',
};

export type PersonDialogTarget = { mode: 'create' } | { mode: 'open'; personId: string };

/**
 * Ficha da pessoa física ou jurídica (REI-701): dados, documentos, endereços, telefones, e-mails e, na física, os
 * vínculos com pessoas jurídicas. Quem só lê vê a ficha sem edição. O papel da pessoa (réu, vítima…) não fica aqui: é
 * definido no vínculo com cada processo. Enquanto salva, a ficha não fecha (nem pelo Esc), para que a resposta não
 * caia numa ficha aberta depois.
 */
export function PersonDialog({ target, canManage, canDelete = false, onCancel, onSaved, onDeleted }: {
  target: PersonDialogTarget;
  canManage: boolean;
  /** Quem tem a permissão person.delete (por padrão magistrada e chefia) exclui pessoa sem vínculo com processo (REI-746). */
  canDelete?: boolean;
  onCancel: () => void;
  onSaved: (person: LawPersonDetail, created: boolean) => void;
  onDeleted?: (person: LawPersonDetail) => void;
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
        <PersonForm title={title} person={loaded.person} editable={canManage} canDelete={canDelete} onCancel={onCancel} onSaved={onSaved} onDeleted={onDeleted}
          onBusy={(value) => { busy.current = value; }} />
      )}
    </dialog>
  );
}

function PersonForm({ title, person, editable, canDelete, onCancel, onSaved, onDeleted, onBusy }: {
  title: string;
  person: LawPersonDetail | null;
  editable: boolean;
  canDelete: boolean;
  onCancel: () => void;
  onSaved: (person: LawPersonDetail, created: boolean) => void;
  onDeleted?: (person: LawPersonDetail) => void;
  onBusy: (busy: boolean) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(person));
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Pessoas de mesmo nome apontadas pela API; o cadastro só segue com a confirmação (REI-705).
  const [homonyms, setHomonyms] = useState<ReadonlyArray<{ id: string; fullName: string }> | null>(null);
  const processes = usePersonProcesses(person?.id ?? null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  // A data de nascimento é anterior a hoje: o último dia aceito é ontem.
  const lastBirthDate = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const { body, problems } = toRegistration(draft, today, !person);
  // Mini formulário sempre visível de cada lista (um item por vez), com o botão de adicionar; a lista fica logo abaixo.
  const [entries, setEntries] = useState<Entries>(() => emptyEntries(draft.nature, draft));
  const [editingAt, setEditingAt] = useState<Partial<Record<EntryList, number>>>({});
  const [entryError, setEntryError] = useState<Partial<Record<EntryList, string>>>({});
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

  const setEntry = <K extends EntryList>(list: K, patch: Partial<Entries[K]>) => {
    setEntries((current) => ({ ...current, [list]: { ...current[list], ...patch } }));
    setEntryError((current) => ({ ...current, [list]: undefined }));
  };
  const clearEntry = (list: EntryList, from: Draft) => {
    setEntries((current) => ({ ...current, [list]: emptyEntries(from.nature, from)[list] }));
    setEditingAt((current) => ({ ...current, [list]: undefined }));
    setEntryError((current) => ({ ...current, [list]: undefined }));
  };
  function addEntry(list: EntryList) {
    const editing = editingAt[list] ?? null;
    // O Enter também chega aqui: o limite vale para o teclado e para o botão.
    if (editing === null && draft[list].length >= LAW_PERSON_LIST_MAX) {
      setEntryError((current) => ({ ...current, [list]: 'Limite de itens atingido. Remova um item para adicionar outro.' }));
      return;
    }
    const message = checkEntry(draft, list, entries[list], editing, today);
    if (message) { setEntryError((current) => ({ ...current, [list]: message })); return; }
    const next = withEntry(draft, list, entries[list] as never, editing);
    setDraft(next);
    clearEntry(list, next);
  }
  function editEntry(list: EntryList, index: number) {
    setEntries((current) => ({ ...current, [list]: { ...draft[list][index] } }));
    setEditingAt((current) => ({ ...current, [list]: index }));
    setEntryError((current) => ({ ...current, [list]: undefined }));
  }
  function removeEntry(list: EntryList, index: number) {
    const rows = draft[list].filter((_, at) => at !== index);
    const next = { ...draft, [list]: list === 'phones' || list === 'whatsapps' ? ensurePrimary(rows as Array<{ primary: boolean }>) : rows } as Draft;
    setDraft(next);
    if (editingAt[list] !== undefined) clearEntry(list, next);
  }
  const makePrimary = (list: 'phones' | 'whatsapps', index: number) => set(list, withPrimary(draft[list] as Array<{ primary: boolean }>, index) as never);

  async function submit(event: FormEvent | null, confirmDuplicateName = false) {
    event?.preventDefault();
    if (!editable || saving) return;
    setTried(true);
    // O que foi digitado num mini formulário e não foi adicionado se perderia: pede para adicionar ou limpar.
    const pending = (Object.keys(entries) as EntryList[]).filter((list) => !isEntryBlank(list, entries[list]));
    if (pending.length > 0) {
      setEntryError(Object.fromEntries(pending.map((list) => [list, editingAt[list] !== undefined ? 'Clique em Atualizar para guardar a alteração, ou cancele a edição.' : 'Clique em Adicionar para incluir este item, ou limpe os campos.'])));
      setProblem('Há dados digitados que ainda não foram adicionados à lista. Adicione-os ou limpe os campos antes de salvar.');
      return;
    }
    if (Object.keys(problems).length > 0) return;
    busy(true);
    setProblem(null);
    setHomonyms(null);
    const payload = confirmDuplicateName ? { ...body, confirmDuplicateName: true } : body;
    try {
      const response = person
        ? await lawSend('PATCH', `/people/${encodeURIComponent(person.id)}`, payload)
        : await lawSend('POST', '/people', payload);
      const saved = ((await response.json()) as { person: LawPersonDetail }).person;
      onBusy(false);
      onSaved(saved, !person);
    } catch (failure) {
      if (failure instanceof LawApiError && failure.code === 'person_name_duplicate') setHomonyms(failure.matches ?? []);
      else setProblem(failure instanceof LawApiError ? failures[failure.code] ?? 'Não foi possível salvar. Tente de novo.' : 'Não foi possível salvar. Tente de novo.');
      busy(false);
    }
  }

  async function remove() {
    if (!person || saving) return;
    busy(true);
    setProblem(null);
    try {
      await lawSend('DELETE', `/people/${encodeURIComponent(person.id)}`);
      onBusy(false);
      onDeleted?.(person);
    } catch (failure) {
      setProblem(failure instanceof LawApiError ? (failure.code === 'permission_denied' ? 'Seu perfil não permite excluir contatos.' : failures[failure.code]) ?? 'Não foi possível excluir. Tente de novo.' : 'Não foi possível excluir. Tente de novo.');
      setConfirmingDelete(false);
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
                  onChange={() => {
                    setDraft((current) => withNature(current, nature));
                    // A lista de documentos muda com a natureza: o item em edição e o aviso do formulário deixam de valer.
                    setEntries((current) => ({ ...current, documents: emptyDocument(nature) }));
                    setEditingAt((current) => ({ ...current, documents: undefined }));
                    setEntryError((current) => ({ ...current, documents: undefined }));
                  }} />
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
              <input type="date" value={draft.birthDate} max={lastBirthDate} {...invalid('birthDate')} onChange={(event) => set('birthDate', event.target.value)} />
            </label>
          </div>
          {error('birthDate')}
          {!legal && (
            <div className="people-form__row people-form__row--birthplace">
              <label>Naturalidade (UF)
                <select value={draft.birthState} onChange={(event) => set('birthState', event.target.value)} {...invalid('birthplace')}>
                  <option value="">Escolha…</option>
                  {LAW_BRAZIL_STATES.map((state) => <option key={state} value={state}>{state}</option>)}
                </select>
              </label>
              <label>Naturalidade (cidade)
                <input type="text" value={draft.birthCity} maxLength={100} placeholder="Nome da cidade" {...invalid('birthplace')}
                  onChange={(event) => set('birthCity', event.target.value)} />
              </label>
            </div>
          )}
          {error('birthplace')}
        </Section>

        <Section title="Documentos" empty="Nenhum documento informado." count={draft.documents.length}>
          {editable && (
            <EntryBox label="Novo documento" addLabel="Adicionar documento" updateLabel="Atualizar documento" editing={editingAt.documents !== undefined} error={entryError.documents}
              full={draft.documents.length >= LAW_PERSON_LIST_MAX && editingAt.documents === undefined} onAdd={() => addEntry('documents')} onCancel={() => clearEntry('documents', draft)}>
              <div className="people-form__row people-form__row--document">
                <label>Tipo
                  <select value={entries.documents.type} onChange={(event) => {
                    const type = event.target.value as LawPersonDocumentType;
                    setEntry('documents', { type, number: formatDocumentNumber(type, entries.documents.number) });
                  }}>
                    {LAW_PERSON_DOCUMENT_TYPES_BY_NATURE[draft.nature].map((type) => <option key={type} value={type}>{documentLabels[type]}</option>)}
                  </select>
                </label>
                <label>Número
                  <input type="text" value={entries.documents.number} maxLength={40}
                    inputMode={entries.documents.type === 'cpf' || entries.documents.type === 'cnpj' ? 'numeric' : undefined}
                    placeholder={placeholders[entries.documents.type]}
                    onChange={(event) => setEntry('documents', { number: formatDocumentNumber(entries.documents.type, event.target.value) })} />
                </label>
                <label>Órgão emissor
                  <input type="text" value={entries.documents.issuer} maxLength={60} placeholder="SSP/BA" onChange={(event) => setEntry('documents', { issuer: event.target.value })} />
                </label>
              </div>
            </EntryBox>
          )}
          <EntryItems label="Documentos informados">
            {draft.documents.map((document, index) => (
              <EntryItem key={index} name={`Documento ${index + 1}`} editable={editable} error={shown[`documents.${index}`]}
                onEdit={() => editEntry('documents', index)} onRemove={() => removeEntry('documents', index)}>
                <strong>{documentLabels[document.type]}</strong> {document.number}{document.issuer ? <span> · {document.issuer}</span> : null}
              </EntryItem>
            ))}
          </EntryItems>
        </Section>

        <Section title="Endereços" empty="Nenhum endereço informado." count={draft.addresses.length}>
          {editable && (
            <EntryBox label="Novo endereço" addLabel="Adicionar endereço" updateLabel="Atualizar endereço" editing={editingAt.addresses !== undefined} error={entryError.addresses}
              full={draft.addresses.length >= LAW_PERSON_LIST_MAX && editingAt.addresses === undefined} onAdd={() => addEntry('addresses')} onCancel={() => clearEntry('addresses', draft)}>
              <div className="people-form__row people-form__row--street">
                <label>Logradouro<input type="text" value={entries.addresses.street} maxLength={200}
                  onChange={(event) => setEntry('addresses', { street: event.target.value })} /></label>
                <label>Número<input type="text" value={entries.addresses.number} maxLength={20} onChange={(event) => setEntry('addresses', { number: event.target.value })} /></label>
              </div>
              <div className="people-form__row">
                <label>Complemento<input type="text" value={entries.addresses.complement} maxLength={120} onChange={(event) => setEntry('addresses', { complement: event.target.value })} /></label>
                <label>Bairro<input type="text" value={entries.addresses.district} maxLength={120} onChange={(event) => setEntry('addresses', { district: event.target.value })} /></label>
              </div>
              <div className="people-form__row people-form__row--city">
                <label>Cidade<input type="text" value={entries.addresses.city} maxLength={120} onChange={(event) => setEntry('addresses', { city: event.target.value })} /></label>
                <label>UF
                  <select value={entries.addresses.state} onChange={(event) => setEntry('addresses', { state: event.target.value })}>
                    {LAW_BRAZIL_STATES.map((state) => <option key={state} value={state}>{state}</option>)}
                  </select>
                </label>
                <label>CEP<input type="text" inputMode="numeric" value={entries.addresses.postalCode} placeholder="00000-000"
                  onChange={(event) => setEntry('addresses', { postalCode: formatPostalCode(event.target.value) })} /></label>
              </div>
            </EntryBox>
          )}
          <EntryItems label="Endereços informados">
            {draft.addresses.map((address, index) => (
              <EntryItem key={index} name={`Endereço ${index + 1}`} editable={editable} error={shown[`addresses.${index}`]}
                onEdit={() => editEntry('addresses', index)} onRemove={() => removeEntry('addresses', index)}>
                {[address.street + (address.number ? `, ${address.number}` : ''), address.complement, address.district, `${address.city}/${address.state}`, address.postalCode]
                  .filter(Boolean).join(' · ')}
              </EntryItem>
            ))}
          </EntryItems>
        </Section>

        <Section title="Telefones" empty="Nenhum telefone informado." count={draft.phones.length}>
          {editable && (
            <EntryBox label="Novo telefone" addLabel="Adicionar telefone" updateLabel="Atualizar telefone" editing={editingAt.phones !== undefined} error={entryError.phones}
              full={draft.phones.length >= LAW_PERSON_LIST_MAX && editingAt.phones === undefined} onAdd={() => addEntry('phones')} onCancel={() => clearEntry('phones', draft)}>
              <div className="people-form__row">
                <label>Telefone<input type="tel" value={entries.phones.number} placeholder="(73) 99999-0000"
                  onChange={(event) => {
                    const number = formatPhone(event.target.value);
                    // A categoria acompanha o número brasileiro enquanto ele é digitado.
                    setEntry('phones', { number, category: categoryOfNumber(phoneDigitsOf(number)) || entries.phones.category });
                  }} /></label>
                <label>Categoria
                  <select value={entries.phones.category} onChange={(event) => setEntry('phones', { category: event.target.value as typeof entries.phones.category })}>
                    <option value="">Escolha…</option>
                    <option value="mobile">Celular</option>
                    <option value="landline">Fixo</option>
                  </select>
                </label>
                <label>Descrição<input type="text" value={entries.phones.label} maxLength={40} placeholder="Recado, trabalho…"
                  onChange={(event) => setEntry('phones', { label: event.target.value })} /></label>
              </div>
              <label className="people-form__nature-option">
                <input type="checkbox" checked={entries.phones.primary} onChange={(event) => setEntry('phones', { primary: event.target.checked })} />
                Telefone principal
              </label>
            </EntryBox>
          )}
          <EntryItems label="Telefones informados">
            {draft.phones.map((phone, index) => (
              <EntryItem key={index} name={`Telefone ${index + 1}`} editable={editable} error={shown[`phones.${index}`]} primary={phone.primary}
                onPrimary={() => makePrimary('phones', index)} onEdit={() => editEntry('phones', index)} onRemove={() => removeEntry('phones', index)}>
                <strong>{phone.number}</strong>{phone.category ? <span> · {phone.category === 'mobile' ? 'Celular' : 'Fixo'}</span> : null}{phone.label ? <span> · {phone.label}</span> : null}
              </EntryItem>
            ))}
          </EntryItems>
        </Section>

        <Section title="Canais WhatsApp" empty="Nenhum canal WhatsApp informado." count={draft.whatsapps.length}>
          {editable && (
            <EntryBox label="Novo canal WhatsApp" addLabel="Adicionar canal WhatsApp" updateLabel="Atualizar canal WhatsApp" editing={editingAt.whatsapps !== undefined} error={entryError.whatsapps}
              full={draft.whatsapps.length >= LAW_PERSON_LIST_MAX && editingAt.whatsapps === undefined} onAdd={() => addEntry('whatsapps')} onCancel={() => clearEntry('whatsapps', draft)}>
              <div className="people-form__row">
                <label>Número do WhatsApp<input type="tel" value={entries.whatsapps.number} placeholder="(73) 99999-0000"
                  onChange={(event) => setEntry('whatsapps', { number: formatPhone(event.target.value) })} /></label>
                <label>Descrição<input type="text" value={entries.whatsapps.label} maxLength={40} placeholder="Pessoal, trabalho…"
                  onChange={(event) => setEntry('whatsapps', { label: event.target.value })} /></label>
              </div>
              <label className="people-form__nature-option">
                <input type="checkbox" checked={entries.whatsapps.primary} onChange={(event) => setEntry('whatsapps', { primary: event.target.checked })} />
                Canal principal
              </label>
            </EntryBox>
          )}
          <EntryItems label="Canais WhatsApp informados">
            {draft.whatsapps.map((channel, index) => (
              <EntryItem key={index} name={`Canal WhatsApp ${index + 1}`} editable={editable} error={shown[`whatsapps.${index}`]} primary={channel.primary}
                onPrimary={() => makePrimary('whatsapps', index)} onEdit={() => editEntry('whatsapps', index)} onRemove={() => removeEntry('whatsapps', index)}>
                <strong>{channel.number}</strong>{categoryOfNumber(phoneDigitsOf(channel.number)) === 'mobile' ? <span> · celular</span> : null}{channel.label ? <span> · {channel.label}</span> : null}
              </EntryItem>
            ))}
          </EntryItems>
          {draft.whatsapps.length > 0 && <p className="panel-note">O cadastro só guarda o número. O sistema não envia mensagens por WhatsApp.</p>}
        </Section>

        <Section title="E-mails" empty="Nenhum e-mail informado." count={draft.emails.length}>
          {editable && (
            <EntryBox label="Novo e-mail" addLabel="Adicionar e-mail" updateLabel="Atualizar e-mail" editing={editingAt.emails !== undefined} error={entryError.emails}
              full={draft.emails.length >= LAW_PERSON_LIST_MAX && editingAt.emails === undefined} onAdd={() => addEntry('emails')} onCancel={() => clearEntry('emails', draft)}>
              <label>E-mail<input type="email" value={entries.emails.address} maxLength={254} onChange={(event) => setEntry('emails', { address: event.target.value })} /></label>
            </EntryBox>
          )}
          <EntryItems label="E-mails informados">
            {draft.emails.map((email, index) => (
              <EntryItem key={index} name={`E-mail ${index + 1}`} editable={editable} error={shown[`emails.${index}`]}
                onEdit={() => editEntry('emails', index)} onRemove={() => removeEntry('emails', index)}>
                {email.address}
              </EntryItem>
            ))}
          </EntryItems>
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
      {person && (
        <section className="people-form__section" aria-label="Processos em que atua">
          <h3>Processos em que atua</h3>
          {processes.status === 'loading' && <p className="panel-note" role="status">Carregando os processos…</p>}
          {processes.status === 'failed' && <p className="panel-error" role="alert">Não foi possível carregar os processos desta pessoa.</p>}
          {processes.status === 'ready' && processes.data.processes.length === 0 && processes.data.hiddenCount === 0 && person.members.length === 0 && (
            <p className="panel-note">Esta pessoa não está vinculada a nenhum processo.</p>
          )}
          {processes.status === 'ready' && processes.data.processes.length > 0 && (
            <table className="task-table people-table">
              <thead><tr><th>Processo</th><th>Papel</th><th>Classe</th></tr></thead>
              <tbody>
                {processes.data.processes.map((process) => (
                  <tr key={`${process.cnj}-${process.role}`}>
                    <td className="processes-date">{process.cnj}</td>
                    <td>{LAW_PROCESS_PERSON_ROLE_LABELS[process.role]}</td>
                    <td>{process.className ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {processes.status === 'ready' && processes.data.hiddenCount > 0 && (
            <p className="panel-note">
              Atua também em {processes.data.hiddenCount} {processes.data.hiddenCount === 1 ? 'processo' : 'processos'} com sigilo que seu perfil não pode ver.
            </p>
          )}
        </section>
      )}
      {homonyms && (
        <div className="panel-error" role="alert">
          <p>Já existe {homonyms.length === 1 ? 'uma pessoa cadastrada' : 'mais de uma pessoa cadastrada'} com este nome na unidade. Confira antes de cadastrar de novo para não duplicar o cadastro.</p>
          <div className="panel-actions">
            <Button appearance="subtle" onClick={() => setHomonyms(null)} isDisabled={saving}>Voltar e conferir</Button>
            <Button appearance="primary" onClick={() => void submit(null, true)} isDisabled={saving}>{person ? 'Salvar mesmo assim' : 'Cadastrar mesmo assim'}</Button>
          </div>
        </div>
      )}
      {tried && Object.keys(problems).length > 0 && <p className="panel-error" role="alert">Corrija os campos destacados antes de salvar.</p>}
      {problem && <p className="panel-error" role="alert">{problem}</p>}
      <div className="panel-actions">
        <Button appearance="subtle" onClick={onCancel} isDisabled={saving}>{editable ? 'Cancelar' : 'Fechar'}</Button>
        {editable && <Button type="submit" appearance="primary" isDisabled={saving}>{person ? 'Salvar alterações' : 'Cadastrar'}</Button>}
      </div>
      {person && canDelete && processes.status === 'ready' && processes.data.processes.length === 0 && processes.data.hiddenCount === 0 && (
        <div className="people-form__section">
          {confirmingDelete ? (
            <>
              <p className="panel-error" role="alert">Excluir {person.fullName}? O cadastro, com documentos e contatos, será apagado e não poderá ser recuperado.</p>
              <div className="panel-actions">
                <Button appearance="subtle" onClick={() => setConfirmingDelete(false)} isDisabled={saving}>Manter a pessoa</Button>
                <Button appearance="primary" onClick={() => void remove()} isDisabled={saving}>Confirmar exclusão</Button>
              </div>
            </>
          ) : (
            <Button appearance="subtle" onClick={() => setConfirmingDelete(true)} isDisabled={saving}>Excluir pessoa</Button>
          )}
        </div>
      )}
    </form>
  );
}

/** Só os dígitos de um telefone formatado, mantendo o "+" do número estrangeiro. */
const phoneDigitsOf = (value: string) => `${value.trim().startsWith('+') ? '+' : ''}${value.replace(/\D/g, '')}`;

type ProcessesView = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; data: LawPersonProcesses };

/** Processos em que a pessoa atua (REI-742); o sigilo já vem aplicado pela API. */
function usePersonProcesses(personId: string | null): ProcessesView {
  const [view, setView] = useState<ProcessesView>({ status: 'loading' });
  useEffect(() => {
    if (!personId) return;
    let live = true;
    lawGet<LawPersonProcesses>(`/people/${encodeURIComponent(personId)}/processes`)
      .then((data) => { if (live) setView({ status: 'ready', data }); })
      .catch(() => { if (live) setView({ status: 'failed' }); });
    return () => { live = false; };
  }, [personId]);
  return view;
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

/** Mini formulário sempre visível: o Enter adiciona o item (e não envia a ficha inteira). */
function EntryBox({ label, addLabel, updateLabel, editing, error, full, onAdd, onCancel, children }: {
  label: string; addLabel: string; updateLabel: string; editing: boolean; error?: string; full: boolean; onAdd: () => void; onCancel: () => void; children: ReactNode;
}) {
  return (
    <div className="people-form__entry" role="group" aria-label={label}
      onKeyDown={(event) => { if (event.key === 'Enter' && event.target instanceof HTMLInputElement) { event.preventDefault(); onAdd(); } }}>
      {children}
      {error && <p className="panel-error" role="alert">{error}</p>}
      {full && <p className="panel-note">Limite de itens atingido. Remova um item para adicionar outro.</p>}
      <div className="people-form__entry-actions">
        <Button onClick={onAdd} isDisabled={full}>{editing ? updateLabel : addLabel}</Button>
        {editing && <Button appearance="subtle" onClick={onCancel}>Cancelar edição</Button>}
      </div>
    </div>
  );
}

/** Itens já adicionados, um por linha. */
function EntryItems({ label, children }: { label: string; children: ReactNode }) {
  return <ul className="people-form__list" aria-label={label}>{children}</ul>;
}

function EntryItem({ name, children, editable, error, primary, onPrimary, onEdit, onRemove }: {
  name: string; children: ReactNode; editable: boolean; error?: string; primary?: boolean; onPrimary?: () => void; onEdit: () => void; onRemove: () => void;
}) {
  return (
    <li className="people-form__list-item" role="group" aria-label={name}>
      <span className="people-form__list-text">{children}{primary ? <span className="people-form__badge"> Principal</span> : null}</span>
      {editable && (
        <span className="people-form__list-actions">
          {onPrimary && !primary && <button type="button" className="people-form__add" aria-label={`Tornar ${name} principal`} onClick={onPrimary}>Tornar principal</button>}
          <button type="button" className="people-form__add" aria-label={`Editar ${name.toLowerCase()}`} onClick={onEdit}>Editar</button>
          <button type="button" className="people-form__remove" aria-label={`Remover ${name.toLowerCase()}`} onClick={onRemove}>Remover</button>
        </span>
      )}
      {error && <p className="panel-error people-form__list-error">{error}</p>}
    </li>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className="people-form__remove" aria-label={label} onClick={onClick}>Remover</button>;
}
