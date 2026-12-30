'use client';

import {
  LAW_BRAZIL_STATES,
  LAW_ORGAN_MAX_DEPTH,
  LAW_ORGAN_PATH_SEPARATOR,
  LAW_PERSON_DOCUMENT_TYPES_BY_NATURE,
  LAW_PERSON_LIST_MAX,
  LAW_PERSON_NATURES,
  LAW_PROCESS_PERSON_ROLE_LABELS,
  LAW_PROFESSION_SUGGESTIONS,
  type LawPersonDetail,
  type LawPersonDocumentType,
  type LawPersonLabels,
} from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';
import { lawQuery } from '../../lib/law-query';
import { Button, Checkbox, DataTable, Dialog, fieldErrors, LoadingState } from '@fokus/ui';
import { documentLabels, formatDocumentNumber, formatPhone, formatPostalCode } from './person-format';
import {
  categoryOfNumber, checkEntry, draftOf, emptyDocument, emptyEntries, formatPersonName, ensurePrimary, isEntryBlank, natureText,
  toRegistration, withEntry, withNature, withPrimary,
  type Draft, type EntryList, type Entries,
} from './person-form-model';

import { phoneDigitsOf, usePersonProcesses, placeholders, COMPANY_LIMIT, useCompanies, companyChoices, useParentOptions, organLabel, CountedList, LabelField, Section, EntryBox, EntryItems, EntryItem } from './person-parts';
import { OrganStructurePanel } from './organ-tree';
import { DuplicatesNotice, MergeHistory, ProvenanceFields, ProvenanceTag, RevealDocuments } from './person-master';
import { canSetConfidentiality } from './person-master-model';
import { addDays, todayInCourt } from '../../lib/dates';
import { useLawSession } from '../session-context';

const failures: Record<string, string> = {
  invalid_person: 'Confira os dados informados. Telefone brasileiro precisa de DDD válido (celular com 9 dígitos, fixo com 8) e a data de nascimento precisa ser anterior a hoje.',
  invalid_company: 'Uma das pessoas jurídicas escolhidas não está mais no cadastro da unidade. Atualize a ficha.',
  person_tax_id_taken: 'Este CPF ou CNPJ já pertence a outro contato da unidade. Busque por ele na lista.',
  person_not_found: 'Este contato não está mais no cadastro da unidade. Atualize a lista.',
  defendant_underage: 'Este contato está vinculado como réu em um processo e não pode constar como menor de 18 anos. Confira a data de nascimento.',
  person_has_links: 'Este contato tem vínculos (processos ou sócios) e não pode ser excluído. Remova os vínculos primeiro.',
  permission_denied: 'Seu perfil não permite alterar contatos.',
  // Hierarquia entre órgãos (REI-799): cada recusa da API diz o motivo.
  organ_cycle: 'Um órgão não pode ficar abaixo dele mesmo nem de um subordinado seu. Escolha outro órgão superior.',
  organ_too_deep: `A estrutura de órgãos tem no máximo ${LAW_ORGAN_MAX_DEPTH} níveis. Com este órgão superior, o ramo passaria disso. Escolha um órgão mais alto na árvore.`,
  organ_parent_not_found: 'O órgão superior escolhido não está mais no cadastro desta unidade. Escolha outro.',
  organ_parent_not_legal: 'O órgão superior precisa ser uma pessoa jurídica.',
  organ_child_not_legal: 'Só pessoa jurídica tem órgão superior.',
  organ_conflict: 'Outra pessoa estava alterando a estrutura de órgãos ao mesmo tempo. Salve de novo.',
  person_has_subordinates: 'Este órgão tem subordinados e não pode ser excluído. Na aba Estrutura, abra cada subordinado e mude ou retire o órgão superior dele.',
};

const PENDING_ENTRIES = 'Há dados digitados que ainda não foram adicionados à lista. Adicione-os ou limpe os campos antes de salvar.';

/** `parent`: no cadastro de um subordinado (REI-799), o órgão superior já vem escolhido, com o caminho até ele. */
export type PersonDialogTarget = { mode: 'create'; parent?: { id: string; label: string } } | { mode: 'open'; personId: string };

/**
 * Ficha da pessoa física ou jurídica (REI-701): dados, documentos, endereços, telefones, e-mails e, na física, os
 * vínculos com pessoas jurídicas. Quem só lê vê a ficha sem edição. O papel da pessoa (réu, vítima…) não fica aqui: é
 * definido no vínculo com cada processo. Enquanto salva, a ficha não fecha (nem pelo Esc), para que a resposta não
 * caia numa ficha aberta depois.
 */
export function PersonDialog({ target, canManage, canDelete = false, onCancel, onSaved, onDeleted, onNavigate }: {
  target: PersonDialogTarget;
  canManage: boolean;
  /** Abre outra ficha ou o cadastro de um subordinado no lugar desta, pela aba Estrutura (REI-799). */
  onNavigate?: (target: PersonDialogTarget) => void;
  /** Permissão efetiva de exclusão, sujeita à integridade dos vínculos na API (REI-746/820). */
  canDelete?: boolean;
  onCancel: () => void;
  onSaved: (person: LawPersonDetail, created: boolean) => void;
  onDeleted?: (person: LawPersonDetail) => void;
}) {
  const busy = useRef(false);
  // Depois de unificar, desfazer ou conferir um contato (REI-842), a ficha é relida e o formulário renasce dela.
  const [version, setVersion] = useState(0);
  const opened = target.mode === 'open' ? target.personId : null;
  const detail = useQuery({
    ...lawQuery<{ person: LawPersonDetail }>(`/people/${encodeURIComponent(opened ?? '')}`),
    enabled: opened !== null, gcTime: 0, refetchOnWindowFocus: false,
  });
  const loaded: { status: 'loading' } | { status: 'failed' } | { status: 'ready'; person: LawPersonDetail | null } = opened === null
    ? { status: 'ready', person: null }
    : detail.isSuccess ? { status: 'ready', person: detail.data.person } : detail.isError ? { status: 'failed' } : { status: 'loading' };

  const title = target.mode === 'create' ? 'Cadastrar pessoa' : canManage ? 'Editar pessoa' : 'Ficha da pessoa';
  return (
    <Dialog className="task-panel people-dialog law-panel" aria-label={title} onDismiss={onCancel} canDismiss={() => !busy.current}>
      {loaded.status === 'loading' && <div className="people-dialog__state"><h2>{title}</h2><LoadingState variant="lines" label="Carregando a ficha…" count={6} /></div>}
      {loaded.status === 'failed' && (
        <div className="people-dialog__state">
          <h2>{title}</h2>
          <p className="panel-error" role="alert">Não foi possível abrir a ficha. Tente de novo em instantes.</p>
          <div className="panel-actions"><Button action="cancel" onClick={onCancel}>Fechar</Button></div>
        </div>
      )}
      {loaded.status === 'ready' && (
        <PersonForm key={target.mode === 'open' ? `${target.personId}-${version}` : `new-${target.parent?.id ?? ''}`} title={title}
          onReload={() => void detail.refetch().then(() => setVersion((current) => current + 1))} person={loaded.person} parentPreset={target.mode === 'create' ? target.parent ?? null : null} editable={canManage} canDelete={canDelete}
          onCancel={onCancel} onSaved={onSaved} onDeleted={onDeleted} onNavigate={onNavigate} onBusy={(value) => { busy.current = value; }} />
      )}
    </Dialog>
  );
}

function PersonForm({ title, person, parentPreset, editable: canEdit, canDelete, onCancel, onSaved, onDeleted, onNavigate, onBusy, onReload }: {
  title: string;
  onReload: () => void;
  person: LawPersonDetail | null;
  parentPreset: { id: string; label: string } | null;
  onNavigate?: (target: PersonDialogTarget) => void;
  editable: boolean;
  canDelete: boolean;
  onCancel: () => void;
  onSaved: (person: LawPersonDetail, created: boolean) => void;
  onDeleted?: (person: LawPersonDetail) => void;
  onBusy: (busy: boolean) => void;
}) {
  const [initialDraft] = useState<Draft>(() => (parentPreset ? { ...draftOf(null), nature: 'legal', parentId: parentPreset.id } : draftOf(person)));
  const [draft, setDraft] = useState<Draft>(initialDraft);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Pessoas de mesmo nome apontadas pela API; o cadastro só segue com a confirmação (REI-705).
  const [homonyms, setHomonyms] = useState<ReadonlyArray<{ id: string; fullName: string }> | null>(null);
  const { authorization } = useLawSession();
  // Sigilo da pessoa (REI-842): fora do grau, a ficha mostra só o nome e os vínculos, sem edição.
  const restricted = person?.restricted === true;
  const editable = canEdit && !restricted;
  const canReveal = Boolean(authorization?.permissions.includes('person.document.reveal'));
  const canMerge = Boolean(authorization?.permissions.includes('person.merge'));
  const canLevel = canSetConfidentiality(authorization?.role);
  const canReadProcesses = Boolean(authorization?.permissions.includes('process.read'));
  const processes = usePersonProcesses(canReadProcesses ? person?.id ?? null : null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // Hoje no calendário da unidade: depois das 21h, o dia em UTC já é o seguinte.
  const today = todayInCourt();
  // A data de nascimento é anterior a hoje: o último dia aceito é ontem.
  const lastBirthDate = addDays(today, -1);
  const { body, problems } = toRegistration(draft, today, !person);
  // Mini formulário de cada lista (um item por vez): só aparece quando o "+" da seção é clicado ou um item é editado,
  // para a ficha não mostrar todos os campos de uma vez. A lista fica logo abaixo.
  const [entries, setEntries] = useState<Entries>(() => emptyEntries(draft.nature, draft));
  const [editingAt, setEditingAt] = useState<Partial<Record<EntryList, number>>>({});
  const [opened, setOpened] = useState<Partial<Record<EntryList, boolean>>>({});
  const showing = (list: EntryList) => editable && (opened[list] === true || editingAt[list] !== undefined);
  // O "+" de cada seção tem id próprio, para o foco voltar a ele quando o formulário fecha.
  const plusId = (list: EntryList) => `person-add-${list}`;
  // Com o formulário já aberto, o "+" só leva o foco a ele: fechar é pelo Cancelar, para nada digitado se perder.
  const openEntry = (list: EntryList) => {
    if (showing(list)) {
      document.getElementById(plusId(list))?.closest('section')?.querySelector<HTMLElement>('.people-form__entry input:not([readonly]), .people-form__entry select:not(:disabled)')?.focus();
      return;
    }
    setOpened((current) => ({ ...current, [list]: true }));
  };
  const [entryError, setEntryError] = useState<Partial<Record<EntryList, string>>>({});
  const shown = tried ? problems : {};
  // Nomes já usados na unidade: complemento, a ficha funciona sem eles.
  const labels = useQuery({ ...lawQuery<LawPersonLabels>('/people/labels'), enabled: editable });
  const legal = draft.nature === 'legal';
  const text = natureText[draft.nature];
  const [companyQuery, setCompanyQuery] = useState('');
  const companies = useCompanies(editable && !legal, companyQuery, person);
  const companyOptions = companyChoices(companies, [...draft.companies.map((company) => company.companyId), entries.companies.companyId]);
  const companyLabel = (id: string) => companyOptions.find((option) => option.id === id)?.name ?? companies.names.get(id) ?? id;

  // Órgão superior (REI-799): busca no servidor, com o caminho de cada opção; o escolhido fica nas opções mesmo fora da busca.
  const [parentQuery, setParentQuery] = useState('');
  const [parentLabels, setParentLabels] = useState<ReadonlyMap<string, string>>(
    () => new Map([...(person?.parent ? [[person.parent.id, person.parent.label] as const] : []), ...(parentPreset ? [[parentPreset.id, parentPreset.label] as const] : [])]));
  const parents = useParentOptions(editable && legal, parentQuery, person?.id ?? null,
    draft.parentId ? { id: draft.parentId, label: parentLabels.get(draft.parentId) ?? draft.parentId } : null);
  // A ficha de um órgão tem as abas Cadastro e Estrutura; o cadastro novo só o campo Órgão superior.
  const hasStructure = person !== null && person.nature === 'legal';
  const [tab, setTab] = useState<'cadastro' | 'estrutura'>('cadastro');
  const [leaving, setLeaving] = useState<PersonDialogTarget | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initialDraft)
    || (Object.keys(entries) as EntryList[]).some((list) => !isEntryBlank(list, entries[list]));
  // Abrir outra ficha descarta o que foi digitado aqui: com alterações, a pessoa confirma antes.
  const go = (target: PersonDialogTarget) => { if (dirty) setLeaving(target); else onNavigate?.(target); };
  const showTab = (next: 'cadastro' | 'estrutura') => { setTab(next); setLeaving(null); };
  const changeParent = () => {
    setTab('cadastro');
    setLeaving(null);
    requestAnimationFrame(() => document.getElementById('person-parent')?.focus());
  };
  const moveTab = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const next = tab === 'cadastro' ? 'estrutura' : 'cadastro';
    showTab(next);
    document.getElementById(`person-tab-${next}`)?.focus();
  };

  // Consulta do CEP (ViaCEP pela API): com os oito dígitos, preenche logradouro, bairro, cidade e UF e leva ao número.
  // Como pede o dicionário de domínio, o que o CEP devolveu fica bloqueado até o CEP mudar; o que veio vazio segue editável.
  const [postal, setPostal] = useState<{ text: string; tone: 'note' | 'error' }>({ text: 'Digite o CEP para preencher o endereço.', tone: 'note' });
  const [postalLocked, setPostalLocked] = useState<ReadonlySet<'street' | 'district' | 'city' | 'state'>>(new Set());
  const postalAsked = useRef('');
  const addressNumber = useRef<HTMLInputElement>(null);
  async function lookUpPostalCode(postalCode: string) {
    const digits = postalCode.replace(/\D/g, '');
    if (postalAsked.current !== digits) setPostalLocked(new Set());
    if (digits.length !== 8) {
      postalAsked.current = '';
      setPostal({ text: 'Digite o CEP para preencher o endereço.', tone: 'note' });
      return;
    }
    if (postalAsked.current === digits) return;
    postalAsked.current = digits;
    setPostal({ text: 'Buscando o endereço do CEP…', tone: 'note' });
    try {
      const found = await lawGet<{ street: string; district: string; city: string; state: string }>(`/people/postal-codes/${digits}`);
      if (postalAsked.current !== digits) return;
      // CEP de cidade inteira vem sem logradouro e bairro: o que já foi digitado nesses campos fica.
      setEntries((current) => ({ ...current, addresses: {
        ...current.addresses,
        street: found.street || current.addresses.street,
        district: found.district || current.addresses.district,
        city: found.city,
        state: found.state,
      } }));
      setPostalLocked(new Set([...(found.street ? ['street' as const] : []), ...(found.district ? ['district' as const] : []), 'city', 'state']));
      setPostal({ text: found.street ? 'Endereço preenchido pelo CEP; para mudá-lo, mude o CEP. Informe o número.' : 'CEP da cidade inteira: informe o logradouro e o bairro.', tone: 'note' });
      addressNumber.current?.focus();
    } catch (failure) {
      if (postalAsked.current !== digits) return;
      setPostal(failure instanceof LawApiError && failure.status === 404
        ? { text: 'CEP não encontrado. Confira o número ou preencha o endereço.', tone: 'error' }
        : { text: 'A consulta de CEP não respondeu. Preencha o endereço.', tone: 'error' });
    }
  }

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const busy = (value: boolean) => { setSaving(value); onBusy(value); };
  // Conferir um contato é pela rota do item (REI-842): a posição só bate com a gravada se nada mudou na ficha.
  const canVerify = editable && person !== null && !dirty;
  async function verifyContact(kind: 'addresses' | 'phones' | 'whatsapps' | 'emails', index: number) {
    if (!person || saving) return;
    busy(true);
    setProblem(null);
    try {
      await lawSend('POST', `/people/${encodeURIComponent(person.id)}/${kind}/${index}/verify`);
      onBusy(false);
      onReload();
    } catch {
      setProblem('Não foi possível marcar o contato como conferido. Tente de novo.');
      busy(false);
    }
  }

  const setEntry = <K extends EntryList>(list: K, patch: Partial<Entries[K]>) => {
    setEntries((current) => ({ ...current, [list]: { ...current[list], ...patch } }));
    setEntryError((current) => ({ ...current, [list]: undefined }));
  };
  const clearEntry = (list: EntryList, from: Draft) => {
    setEntries((current) => ({ ...current, [list]: emptyEntries(from.nature, from)[list] }));
    if (list === 'companies') setCompanyQuery('');
    if (list === 'addresses') {
      postalAsked.current = '';
      setPostalLocked(new Set());
      setPostal({ text: 'Digite o CEP para preencher o endereço.', tone: 'note' });
    }
    setEditingAt((current) => ({ ...current, [list]: undefined }));
    setEntryError((current) => ({ ...current, [list]: undefined }));
    // O formulário fecha e o foco volta ao "+" da seção, de onde o próximo item pode ser aberto.
    setOpened((current) => ({ ...current, [list]: false }));
    // O aviso de dados pendentes deixa de valer quando o formulário que o causou fecha.
    setProblem((current) => (current === PENDING_ENTRIES ? null : current));
    requestAnimationFrame(() => document.getElementById(plusId(list))?.focus());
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
    if (list === 'addresses') {
      // Endereço já salvo volta todo editável; o CEP só é consultado de novo se mudar.
      postalAsked.current = draft.addresses[index].postalCode.replace(/\D/g, '');
      setPostalLocked(new Set());
      setPostal({ text: 'Mude o CEP para preencher o endereço de novo.', tone: 'note' });
    }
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
      setProblem(PENDING_ENTRIES);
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

  const processesTable = processes.status === 'ready' && (
    <DataTable className="task-table people-table" rows={processes.data.processes} getRowId={(process) => `${process.cnj}-${process.role}`}
      columns={[
        { id: 'cnj', header: 'Processo', className: 'processes-date', cell: (process) => process.cnj },
        { id: 'role', header: 'Papel', cell: (process) => process.roleLabel ?? LAW_PROCESS_PERSON_ROLE_LABELS[process.role] },
        { id: 'class', header: 'Classe', cell: (process) => process.className ?? '—' },
      ]} />
  );

  const fields = fieldErrors('person', shown);
  const error = (key: string) => fields.message(key, 'p');
  const invalid = fields.described;

  return (
    <>
    <div className="people-dialog__title">
      <h2>{title}</h2>
      {person?.detained && <span className="people-detained">Réu preso</span>}
    </div>
    {hasStructure && (
      <div className="people-tabs" role="tablist" aria-label="Seções da ficha">
        {(['cadastro', 'estrutura'] as const).map((id) => (
          <button key={id} id={`person-tab-${id}`} type="button" role="tab" aria-selected={tab === id} aria-controls={`person-panel-${id}`}
            tabIndex={tab === id ? 0 : -1} onClick={() => showTab(id)} onKeyDown={moveTab}>{id === 'cadastro' ? 'Cadastro' : 'Estrutura'}</button>
        ))}
      </div>
    )}
    <div id="person-panel-cadastro" role={hasStructure ? 'tabpanel' : undefined} aria-labelledby={hasStructure ? 'person-tab-cadastro' : undefined} hidden={tab !== 'cadastro'}>
    <form onSubmit={(event) => void submit(event)} noValidate>
      <p className="panel-note">Dados da própria pessoa. O papel em cada processo (réu, vítima, testemunha…) é definido no vínculo com o processo.</p>
      {restricted && (
        <p className="panel-error" role="status">Esta pessoa está sob sigilo de grau acima do seu perfil. Os documentos e os contatos ficam ocultos e a ficha não pode ser alterada.</p>
      )}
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
                    // O formulário de documento segue aberto se estava (mesmo que por um item em edição), agora vazio.
                    setOpened((current) => ({ ...current, documents: current.documents === true || editingAt.documents !== undefined }));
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
              onChange={(event) => set('fullName', event.target.value)}
              // Pessoa física: ao sair do campo, o nome fica com iniciais maiúsculas, como será gravado.
              onBlur={(event) => { if (!legal) set('fullName', formatPersonName(event.target.value)); }} />
          </label>
          {error('fullName')}
          <div className="people-form__row">
            {legal && (
              <label>Nome fantasia
                <input type="text" value={draft.tradeName} maxLength={255} onChange={(event) => set('tradeName', event.target.value)} />
              </label>
            )}
            {!legal && (
              <label>Data de nascimento
                <input type="date" value={draft.birthDate} max={lastBirthDate} {...invalid('birthDate')} onChange={(event) => set('birthDate', event.target.value)} />
              </label>
            )}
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
          {canLevel && (
            <label>Sigilo da pessoa
              <select value={draft.confidentialityLevel} {...invalid('confidentialityLevel')} onChange={(event) => set('confidentialityLevel', Number(event.target.value))}>
                <option value={0}>Sem sigilo</option>
                {[1, 2, 3, 4, 5].map((level) => <option key={level} value={level}>Grau {level}</option>)}
              </select>
            </label>
          )}
          {canLevel && <p className="panel-note">Com sigilo, quem não lê o grau vê só o nome: documentos e contatos ficam ocultos, como nos processos.</p>}
          {error('confidentialityLevel')}
        </Section>

        {legal && (
          <Section title="Órgão superior">
            {/* O Enter na busca só busca: não grava a ficha. */}
            <label>Buscar órgão superior
              <input type="search" value={parentQuery} maxLength={255} placeholder="Nome ou razão social do órgão"
                onChange={(event) => setParentQuery(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); } }} />
            </label>
            <label>Órgão superior
              <select id="person-parent" value={draft.parentId}
                onChange={(event) => {
                  const id = event.target.value;
                  const label = parents.options.find((option) => option.id === id)?.label;
                  if (label) setParentLabels((current) => new Map(current).set(id, label));
                  set('parentId', id);
                }}>
                <option value="">Nenhum (órgão de nível mais alto)</option>
                {parents.options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
              </select>
            </label>
            {parents.status === 'failed' && <p className="panel-error">Não foi possível carregar os órgãos da unidade.</p>}
            <p className="panel-note">
              Opcional. Cada opção mostra o caminho até o órgão ({`Polícia Civil${LAW_ORGAN_PATH_SEPARATOR}DPM${LAW_ORGAN_PATH_SEPARATOR}1ª DT`}).
              A estrutura tem no máximo {LAW_ORGAN_MAX_DEPTH} níveis, e este órgão e os seus subordinados não aparecem na lista.
            </p>
          </Section>
        )}

        {!legal && (
          <LabelField label="Profissão" hint="Ex.: Policial militar" chosen={draft.professions} editable={editable}
            known={[...new Set([...(labels.data?.professions ?? []), ...LAW_PROFESSION_SUGGESTIONS])]} onChange={(names) => set('professions', names)} />
        )}
        <LabelField label="Etiquetas" hint="Ex.: Atende só à tarde" chosen={draft.tags} known={labels.data?.tags ?? []} editable={editable} onChange={(names) => set('tags', names)} />

        <Section title="Documentos" empty="Nenhum documento informado." count={draft.documents.length}
          onAdd={editable ? () => openEntry('documents') : undefined} addLabel="Novo documento" adding={showing('documents')} addId={plusId('documents')}>
          {showing('documents') && (
            <EntryBox label="Novo documento" addLabel="Adicionar documento" updateLabel="Atualizar documento" editing={editingAt.documents !== undefined} error={entryError.documents}
              full={draft.documents.length >= LAW_PERSON_LIST_MAX && editingAt.documents === undefined} onAdd={() => addEntry('documents')} onCancel={() => clearEntry('documents', draft)}>
              <div className="people-form__row people-form__row--document">
                <label>Tipo
                  <select value={entries.documents.type} onChange={(event) => {
                    const type = event.target.value as LawPersonDocumentType;
                    // Trocar o tipo de um mascarado pede o número de novo.
                    setEntry('documents', entries.documents.masked ? { type, number: '', masked: false } : { type, number: formatDocumentNumber(type, entries.documents.number) });
                  }}>
                    {LAW_PERSON_DOCUMENT_TYPES_BY_NATURE[draft.nature].map((type) => <option key={type} value={type}>{documentLabels[type]}</option>)}
                  </select>
                </label>
                <label>Número
                  <input type="text" value={entries.documents.number} maxLength={40}
                    inputMode={entries.documents.type === 'cpf' ? 'numeric' : undefined}
                    placeholder={placeholders[entries.documents.type]}
                    onFocus={(event) => { if (entries.documents.masked) event.target.select(); }}
                    onChange={(event) => setEntry('documents', { number: formatDocumentNumber(entries.documents.type, event.target.value), masked: false })} />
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
          {person && canReveal && draft.documents.some((document) => document.masked) && <RevealDocuments personId={person.id} />}
        </Section>

        <Section title="Endereços" empty="Nenhum endereço informado." count={draft.addresses.length}
          onAdd={editable ? () => openEntry('addresses') : undefined} addLabel="Novo endereço" adding={showing('addresses')} addId={plusId('addresses')}>
          {showing('addresses') && (
            <EntryBox label="Novo endereço" addLabel="Adicionar endereço" updateLabel="Atualizar endereço" editing={editingAt.addresses !== undefined} error={entryError.addresses}
              full={draft.addresses.length >= LAW_PERSON_LIST_MAX && editingAt.addresses === undefined} onAdd={() => addEntry('addresses')} onCancel={() => clearEntry('addresses', draft)}>
              <div className="people-form__row people-form__row--postal">
                <label>CEP<input type="text" inputMode="numeric" value={entries.addresses.postalCode} placeholder="00000-000" aria-describedby="people-form-postal-status"
                  onChange={(event) => {
                    const postalCode = formatPostalCode(event.target.value);
                    setEntry('addresses', { postalCode });
                    void lookUpPostalCode(postalCode);
                  }} /></label>
                <p id="people-form-postal-status" className={postal.tone === 'error' ? 'panel-error' : 'panel-note'} aria-live="polite">{postal.text}</p>
              </div>
              <div className="people-form__row people-form__row--street">
                <label>Logradouro<input type="text" value={entries.addresses.street} maxLength={200} readOnly={postalLocked.has('street')}
                  onChange={(event) => setEntry('addresses', { street: event.target.value })} /></label>
                <label>Número<input ref={addressNumber} type="text" value={entries.addresses.number} maxLength={20} onChange={(event) => setEntry('addresses', { number: event.target.value })} /></label>
              </div>
              <div className="people-form__row">
                <label>Complemento<input type="text" value={entries.addresses.complement} maxLength={120} onChange={(event) => setEntry('addresses', { complement: event.target.value })} /></label>
                <label>Bairro<input type="text" value={entries.addresses.district} maxLength={120} readOnly={postalLocked.has('district')} onChange={(event) => setEntry('addresses', { district: event.target.value })} /></label>
              </div>
              <div className="people-form__row people-form__row--city">
                <label>Cidade<input type="text" value={entries.addresses.city} maxLength={120} readOnly={postalLocked.has('city')} onChange={(event) => setEntry('addresses', { city: event.target.value })} /></label>
                <label>UF
                  <select value={entries.addresses.state} disabled={postalLocked.has('state')} onChange={(event) => setEntry('addresses', { state: event.target.value })}>
                    {LAW_BRAZIL_STATES.map((state) => <option key={state} value={state}>{state}</option>)}
                  </select>
                </label>
              </div>
              <ProvenanceFields value={entries.addresses} today={today} onChange={(patch) => setEntry('addresses', patch)} />
            </EntryBox>
          )}
          <EntryItems label="Endereços informados">
            {draft.addresses.map((address, index) => (
              <EntryItem key={index} name={`Endereço ${index + 1}`} editable={editable} error={shown[`addresses.${index}`]}
                onEdit={() => editEntry('addresses', index)} onRemove={() => removeEntry('addresses', index)}>
                {[address.street + (address.number ? `, ${address.number}` : ''), address.complement, address.district, `${address.city}/${address.state}`, address.postalCode]
                  .filter(Boolean).join(' · ')}
                <ProvenanceTag value={address} />
                {canVerify && address.source && !address.verifiedAt ? <Button action="mark" onClick={() => void verifyContact('addresses', index)} isDisabled={saving}>Marcar como conferido</Button> : null}
              </EntryItem>
            ))}
          </EntryItems>
        </Section>

        <Section title="Telefones" empty="Nenhum telefone informado." count={draft.phones.length}
          onAdd={editable ? () => openEntry('phones') : undefined} addLabel="Novo telefone" adding={showing('phones')} addId={plusId('phones')}>
          {showing('phones') && (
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
              <ProvenanceFields value={entries.phones} today={today} onChange={(patch) => setEntry('phones', patch)} />
              <Checkbox label="Telefone principal" isChecked={entries.phones.primary} onChange={(event) => setEntry('phones', { primary: event.target.checked })} />
            </EntryBox>
          )}
          <EntryItems label="Telefones informados">
            {draft.phones.map((phone, index) => (
              <EntryItem key={index} name={`Telefone ${index + 1}`} editable={editable} error={shown[`phones.${index}`]} primary={phone.primary}
                onPrimary={() => makePrimary('phones', index)} onEdit={() => editEntry('phones', index)} onRemove={() => removeEntry('phones', index)}>
                <strong>{phone.number}</strong>{phone.category ? <span> · {phone.category === 'mobile' ? 'Celular' : 'Fixo'}</span> : null}{phone.label ? <span> · {phone.label}</span> : null}
                <ProvenanceTag value={phone} />
                {canVerify && phone.source && !phone.verifiedAt ? <Button action="mark" onClick={() => void verifyContact('phones', index)} isDisabled={saving}>Marcar como conferido</Button> : null}
              </EntryItem>
            ))}
          </EntryItems>
        </Section>

        <Section title="Canais WhatsApp" empty="Nenhum canal WhatsApp informado." count={draft.whatsapps.length}
          onAdd={editable ? () => openEntry('whatsapps') : undefined} addLabel="Novo canal WhatsApp" adding={showing('whatsapps')} addId={plusId('whatsapps')}>
          {showing('whatsapps') && (
            <EntryBox label="Novo canal WhatsApp" addLabel="Adicionar canal WhatsApp" updateLabel="Atualizar canal WhatsApp" editing={editingAt.whatsapps !== undefined} error={entryError.whatsapps}
              full={draft.whatsapps.length >= LAW_PERSON_LIST_MAX && editingAt.whatsapps === undefined} onAdd={() => addEntry('whatsapps')} onCancel={() => clearEntry('whatsapps', draft)}>
              <div className="people-form__row">
                <label>Número do WhatsApp<input type="tel" value={entries.whatsapps.number} placeholder="(73) 99999-0000"
                  onChange={(event) => setEntry('whatsapps', { number: formatPhone(event.target.value) })} /></label>
                <label>Descrição<input type="text" value={entries.whatsapps.label} maxLength={40} placeholder="Pessoal, trabalho…"
                  onChange={(event) => setEntry('whatsapps', { label: event.target.value })} /></label>
              </div>
              <ProvenanceFields value={entries.whatsapps} today={today} onChange={(patch) => setEntry('whatsapps', patch)} />
              <Checkbox label="Canal principal" isChecked={entries.whatsapps.primary} onChange={(event) => setEntry('whatsapps', { primary: event.target.checked })} />
            </EntryBox>
          )}
          <EntryItems label="Canais WhatsApp informados">
            {draft.whatsapps.map((channel, index) => (
              <EntryItem key={index} name={`Canal WhatsApp ${index + 1}`} editable={editable} error={shown[`whatsapps.${index}`]} primary={channel.primary}
                onPrimary={() => makePrimary('whatsapps', index)} onEdit={() => editEntry('whatsapps', index)} onRemove={() => removeEntry('whatsapps', index)}>
                <strong>{channel.number}</strong>{categoryOfNumber(phoneDigitsOf(channel.number)) === 'mobile' ? <span> · celular</span> : null}{channel.label ? <span> · {channel.label}</span> : null}
                <ProvenanceTag value={channel} />
                {canVerify && channel.source && !channel.verifiedAt ? <Button action="mark" onClick={() => void verifyContact('whatsapps', index)} isDisabled={saving}>Marcar como conferido</Button> : null}
              </EntryItem>
            ))}
          </EntryItems>
          {draft.whatsapps.length > 0 && <p className="panel-note">O cadastro só guarda o número. O sistema não envia mensagens por WhatsApp.</p>}
        </Section>

        <Section title="E-mails" empty="Nenhum e-mail informado." count={draft.emails.length}
          onAdd={editable ? () => openEntry('emails') : undefined} addLabel="Novo e-mail" adding={showing('emails')} addId={plusId('emails')}>
          {showing('emails') && (
            <EntryBox label="Novo e-mail" addLabel="Adicionar e-mail" updateLabel="Atualizar e-mail" editing={editingAt.emails !== undefined} error={entryError.emails}
              full={draft.emails.length >= LAW_PERSON_LIST_MAX && editingAt.emails === undefined} onAdd={() => addEntry('emails')} onCancel={() => clearEntry('emails', draft)}>
              <label>E-mail<input type="email" value={entries.emails.address} maxLength={254} onChange={(event) => setEntry('emails', { address: event.target.value })} /></label>
              <ProvenanceFields value={entries.emails} today={today} onChange={(patch) => setEntry('emails', patch)} />
            </EntryBox>
          )}
          <EntryItems label="E-mails informados">
            {draft.emails.map((email, index) => (
              <EntryItem key={index} name={`E-mail ${index + 1}`} editable={editable} error={shown[`emails.${index}`]}
                onEdit={() => editEntry('emails', index)} onRemove={() => removeEntry('emails', index)}>
                {email.address}
                <ProvenanceTag value={email} />
                {canVerify && email.source && !email.verifiedAt ? <Button action="mark" onClick={() => void verifyContact('emails', index)} isDisabled={saving}>Marcar como conferido</Button> : null}
              </EntryItem>
            ))}
          </EntryItems>
        </Section>

        {!legal && (
          <Section title="Pessoas jurídicas vinculadas" empty="Nenhuma pessoa jurídica vinculada." count={draft.companies.length}
            onAdd={editable && (companyOptions.length > 0 || companyQuery) ? () => openEntry('companies') : undefined}
            addLabel="Novo vínculo" adding={showing('companies')} addId={plusId('companies')}>
            {editable && companies.status === 'failed' && <p className="panel-error">Não foi possível carregar as pessoas jurídicas da unidade.</p>}
            {editable && companies.status === 'ready' && companies.list.length === 0 && (
              <p className="panel-note">{companyQuery.trim()
                ? 'Nenhuma pessoa jurídica encontrada com essa busca.'
                : 'Cadastre primeiro a pessoa jurídica para vinculá-la aqui.'}</p>
            )}
            {showing('companies') && (
              <EntryBox label="Novo vínculo" addLabel="Vincular pessoa jurídica" updateLabel="Atualizar vínculo" editing={editingAt.companies !== undefined} error={entryError.companies}
                full={draft.companies.length >= LAW_PERSON_LIST_MAX && editingAt.companies === undefined} onAdd={() => addEntry('companies')} onCancel={() => clearEntry('companies', draft)}>
                {/* O Enter na busca só busca: não vincula a pessoa jurídica que estiver escolhida. */}
                <label>Buscar pessoa jurídica
                  <input type="search" value={companyQuery} maxLength={255} placeholder="Razão social ou nome fantasia"
                    onChange={(event) => setCompanyQuery(event.target.value)}
                    onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); } }} />
                </label>
                {companies.list.length >= COMPANY_LIMIT && (
                  <p className="panel-note">Mostrando as primeiras {COMPANY_LIMIT} pessoas jurídicas. Busque pelo nome para encontrar as demais.</p>
                )}
                <div className="people-form__row">
                  <label>Pessoa jurídica
                    <select value={entries.companies.companyId} onChange={(event) => setEntry('companies', { companyId: event.target.value })}>
                      <option value="">Escolha…</option>
                      {companyOptions.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                    </select>
                  </label>
                  <label>Função
                    <input type="text" value={entries.companies.role} maxLength={80} placeholder="Sócio, representante legal, empregado…"
                      onChange={(event) => setEntry('companies', { role: event.target.value })} />
                  </label>
                </div>
              </EntryBox>
            )}
            <EntryItems label="Pessoas jurídicas vinculadas">
              {draft.companies.map((company, index) => (
                <EntryItem key={index} name={`Vínculo ${index + 1}`} editable={editable} error={shown[`companies.${index}`]}
                  onEdit={() => editEntry('companies', index)} onRemove={() => removeEntry('companies', index)}>
                  <strong>{companyLabel(company.companyId)}</strong>{company.role ? <span> · {company.role}</span> : null}
                </EntryItem>
              ))}
            </EntryItems>
          </Section>
        )}
      </fieldset>
      {/* Um órgão pode ter muitos vínculos: a ficha mostra a quantidade, e a lista só a pedido. Fica fora do fieldset
          para o botão funcionar também para quem só lê. */}
      {legal && person && (
        <Section title="Pessoas físicas vinculadas">
          <CountedList id="person-members" count={person.members.length} one="1 pessoa vinculada" many="pessoas vinculadas" none="Nenhuma pessoa física vinculada." subject="pessoas">
            <ul className="people-form__members">
              {person.members.map((member) => (
                <li key={member.personId}>{member.fullName}{member.role ? <span> · {member.role}</span> : null}</li>
              ))}
            </ul>
          </CountedList>
          <p className="panel-note">O vínculo é feito na ficha da pessoa física.</p>
        </Section>
      )}
      {person && canReadProcesses && (
        <section className="people-form__section" aria-label="Processos em que atua">
          <h3>Processos em que atua</h3>
          {processes.status === 'loading' && <LoadingState variant="list" label="Carregando os processos…" count={3} />}
          {processes.status === 'failed' && <p className="panel-error" role="alert">Não foi possível carregar os processos desta pessoa.</p>}
          {processes.status === 'ready' && processes.data.processes.length === 0 && (
            <p className="panel-note">Nenhum processo disponível para consulta nesta ficha.</p>
          )}
          {processes.status === 'ready' && processes.data.processes.length > 0 && (legal ? (
            <CountedList id="person-processes" count={processes.data.processes.length} one="1 processo vinculado" many="processos vinculados" subject="processos">{processesTable}</CountedList>
          ) : processesTable)}
        </section>
      )}
      {person && !restricted && <DuplicatesNotice person={person} canMerge={canMerge && editable} onChanged={onReload} />}
      {person && canMerge && <MergeHistory personId={person.id} onChanged={onReload} />}
      {homonyms && (
        <div className="panel-error" role="alert">
          <p>Já existe {homonyms.length === 1 ? 'uma pessoa cadastrada' : 'mais de uma pessoa cadastrada'} com este nome na unidade. Confira antes de cadastrar de novo para não duplicar o cadastro.</p>
          <div className="panel-actions">
            <Button action="back" onClick={() => setHomonyms(null)} isDisabled={saving}>Voltar e conferir</Button>
            <Button action={person ? 'confirm' : 'create'} onClick={() => void submit(null, true)} isDisabled={saving}>{person ? 'Salvar mesmo assim' : 'Cadastrar mesmo assim'}</Button>
          </div>
        </div>
      )}
      {tried && Object.keys(problems).length > 0 && <p className="panel-error" role="alert">Corrija os campos destacados antes de salvar.</p>}
      {problem && <p className="panel-error" role="alert">{problem}</p>}
      <div className="panel-actions">
        <Button action="cancel" onClick={onCancel} isDisabled={saving}>{editable ? 'Cancelar' : 'Fechar'}</Button>
        {editable && <Button action={person ? 'confirm' : 'create'} type="submit" isDisabled={saving}>{person ? 'Salvar alterações' : 'Cadastrar'}</Button>}
      </div>
      {person && canDelete && processes.status === 'ready' && processes.data.processes.length === 0 && (
        <div className="people-form__section">
          {confirmingDelete ? (
            <>
              <p className="panel-error" role="alert">Excluir {person.fullName}? O cadastro, com documentos e contatos, será apagado e não poderá ser recuperado.</p>
              <div className="panel-actions">
                <Button action="cancel" onClick={() => setConfirmingDelete(false)} isDisabled={saving}>Manter a pessoa</Button>
                <Button action="delete-final" onClick={() => void remove()} isDisabled={saving}>Confirmar exclusão</Button>
              </div>
            </>
          ) : (
            <Button action="delete" onClick={() => setConfirmingDelete(true)} isDisabled={saving}>Excluir pessoa</Button>
          )}
        </div>
      )}
    </form>
    </div>
    {hasStructure && person && (
      <div id="person-panel-estrutura" role="tabpanel" aria-labelledby="person-tab-estrutura" hidden={tab !== 'estrutura'}>
        {tab === 'estrutura' && (
          <OrganStructurePanel personId={person.id} canManage={editable} onOpen={(id) => go({ mode: 'open', personId: id })}
            onAddSubordinate={() => go({ mode: 'create', parent: { id: person.id, label: [person.parent?.label, organLabel(person)].filter(Boolean).join(LAW_ORGAN_PATH_SEPARATOR) } })}
            onChangeParent={changeParent} />
        )}
        {leaving && (
          <div className="panel-error" role="alert">
            <p>Há alterações na ficha que ainda não foram salvas. Abrir outra ficha as descarta.</p>
            <div className="panel-actions">
              <Button action="back" onClick={() => setLeaving(null)}>Continuar nesta ficha</Button>
              <Button action="interrupt" onClick={() => onNavigate?.(leaving)}>Descartar e abrir</Button>
            </div>
          </div>
        )}
        <div className="panel-actions"><Button action="cancel" onClick={onCancel}>Fechar</Button></div>
      </div>
    )}
    </>
  );
}
