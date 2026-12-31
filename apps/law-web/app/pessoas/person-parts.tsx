'use client';

/** Hooks e peças de apresentação da ficha de contato, separados do formulário (REI-777). */
import { Button } from '@fokus/ui';
import { LAW_ORGAN_PATH_SEPARATOR, LAW_PERSON_LABEL_MAX_LENGTH, LAW_PERSON_LIST_MAX, type LawPerson, type LawPersonDetail, type LawPersonDocumentType, type LawPersonProcesses } from '@fokus/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { lawQuery } from '../../lib/law-query';
import { peopleQuery } from '../../lib/people-search';
import { useDebouncedValue } from '../../lib/use-debounced-value';
import { withLabel } from './person-form-model';

/** Só os dígitos de um telefone formatado, mantendo o "+" do número estrangeiro. */
export const phoneDigitsOf = (value: string) => `${value.trim().startsWith('+') ? '+' : ''}${value.replace(/\D/g, '')}`;

type ProcessesView = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; data: LawPersonProcesses };

/** Processos em que a pessoa atua (REI-742); o sigilo já vem aplicado pela API. */
export function usePersonProcesses(personId: string | null): ProcessesView {
  const query = useQuery({
    ...lawQuery<LawPersonProcesses>(personId ? `/people/${encodeURIComponent(personId)}/processes` : ''),
    enabled: personId !== null,
  });
  if (query.data) return { status: 'ready', data: query.data };
  return query.isError ? { status: 'failed' } : { status: 'loading' };
}

export const placeholders: Partial<Record<LawPersonDocumentType, string>> = { cpf: '000.000.000-00', cnpj: '00.000.000/0000-00' };

/** Mesmo teto da lista da API (LAW_PEOPLE_LIST_LIMIT): acima dele, o vínculo pede uma busca. */
export const COMPANY_LIMIT = 200;
const companyName = (company: LawPerson) => (company.tradeName ? `${company.fullName} (${company.tradeName})` : company.fullName);

type Companies = { status: 'idle' | 'loading' | 'ready' | 'failed'; list: LawPerson[]; names: ReadonlyMap<string, string> };

/**
 * Pessoas jurídicas da unidade para o vínculo, buscadas no servidor pela razão social ou pelo nome fantasia. Os nomes
 * já vistos (e os das jurídicas já vinculadas) ficam guardados, para que a escolha feita continue legível depois de
 * uma nova busca.
 */
export function useCompanies(enabled: boolean, query: string, person: LawPersonDetail | null): Companies {
  const text = useDebouncedValue(query.trim(), query ? 250 : 0);
  const search = new URLSearchParams({ nature: 'legal' });
  if (text) search.set('q', text);
  // Enquanto a nova busca não chega, a lista anterior continua na tela.
  const companies = useQuery({ ...peopleQuery(search), enabled, placeholderData: keepPreviousData });
  const [names, setNames] = useState<ReadonlyMap<string, string>>(
    () => new Map((person?.companies ?? []).map((company) => [company.companyId, company.companyName])),
  );
  const [named, setNamed] = useState<unknown>(null);
  if (companies.data && companies.data !== named) {
    setNamed(companies.data);
    setNames((current) => new Map([...current, ...companies.data.people.map((company) => [company.id, companyName(company)] as const)]));
  }
  const status: Companies['status'] = companies.isError ? 'failed' : companies.data ? 'ready' : enabled && companies.isFetching ? 'loading' : 'idle';
  return { status, list: companies.isError ? [] : companies.data?.people ?? [], names };
}

/** Opções do vínculo: o resultado da busca e as jurídicas já escolhidas no rascunho, mesmo fora do resultado. */
export function companyChoices(companies: Companies, selected: readonly string[]): Array<{ id: string; name: string }> {
  const options = new Map(companies.list.map((company) => [company.id, companyName(company)]));
  for (const id of selected) if (id && !options.has(id)) options.set(id, companies.names.get(id) ?? id);
  return [...options].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

/** Nome de um órgão nas opções e na árvore: o nome fantasia, que é como o órgão é chamado, ou a razão social. */
export const organLabel = (organ: Pick<LawPerson, 'fullName' | 'tradeName'>): string => organ.tradeName || organ.fullName;

type ParentOptions = { status: 'idle' | 'loading' | 'ready' | 'failed'; options: Array<{ id: string; label: string }> };

/**
 * Busca do campo Órgão superior (REI-799): pessoas jurídicas da unidade pelo nome, cada uma com o caminho até ela
 * ("Polícia Civil › DPM › 1ª DT"). O servidor deixa de fora o órgão aberto e os seus subordinados, que fechariam um
 * ciclo. O órgão já escolhido continua nas opções mesmo fora do resultado da busca, com o rótulo que a ficha trouxe.
 */
export function useParentOptions(enabled: boolean, query: string, personId: string | null, selected: { id: string; label: string } | null): ParentOptions {
  const text = useDebouncedValue(query.trim(), query ? 250 : 0);
  const search = new URLSearchParams({ nature: 'legal' });
  if (text) search.set('q', text);
  if (personId) search.set('excludeSubtreeOf', personId);
  const found = useQuery({ ...peopleQuery(search), enabled, placeholderData: keepPreviousData });
  const options = new Map((found.isError ? [] : found.data?.people ?? []).map((entry): [string, string] => [entry.id,
    [...(entry.parentPath ? [entry.parentPath] : []), organLabel(entry)].join(LAW_ORGAN_PATH_SEPARATOR)]));
  if (selected && !options.has(selected.id)) options.set(selected.id, selected.label);
  const status: ParentOptions['status'] = found.isError ? 'failed' : found.data ? 'ready' : enabled && found.isFetching ? 'loading' : 'idle';
  return { status, options: [...options].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label, 'pt-BR')) };
}

function PlusIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** Quantidade de vínculos, com botão para abrir e fechar a lista completa (Jorge, 28/12/2026). */
export function CountedList({ id, count, one, many, none, subject, children }: {
  id: string; count: number; one: string; many: string; none?: string;
  /** O que a lista traz, para o nome acessível do botão. */
  subject: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  if (count === 0) return none ? <p className="panel-note">{none}</p> : null;
  return (
    <>
      <div className="people-form__count">
        <strong>{count === 1 ? one : `${count.toLocaleString('pt-BR')} ${many}`}</strong>
        <button type="button" className="fs-btn act-open" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          {open ? 'Ocultar lista' : 'Ver lista completa'}<span className="visually-hidden"> de {subject}</span>
        </button>
      </div>
      <div id={id} className="people-form__full" hidden={!open}>{open && children}</div>
    </>
  );
}

/**
 * Seção da ficha. Com `onAdd`, o título ganha o botão "+" que abre o formulário do item (como o lápis do card de
 * processo): o formulário só aparece quando pedido, para a ficha não mostrar todos os campos de uma vez.
 */
export function Section({ title, children, empty, count, onAdd, addLabel, adding = false, addId }: {
  title: string;
  children: ReactNode;
  empty?: string;
  count?: number;
  onAdd?: () => void;
  /** Nome acessível do "+", igual ao nome do formulário que ele abre (ex.: "Novo documento"). */
  addLabel?: string;
  /** O formulário do item está aberto. */
  adding?: boolean;
  addId?: string;
}) {
  return (
    <section className="people-form__section" aria-label={title}>
      <div className="people-form__section-head">
        <h3>{title}</h3>
        {onAdd && addLabel && (
          <button id={addId} type="button" className="people-form__plus" aria-label={addLabel} title={addLabel} aria-expanded={adding} onClick={onAdd}>
            <PlusIcon />
          </button>
        )}
      </div>
      {children}
      {count === 0 && empty && <p className="panel-note">{empty}</p>}
    </section>
  );
}

/**
 * Formulário de um item, aberto pelo "+" da seção ou pelo Editar de um item. Abre com o foco no primeiro campo; o Enter
 * adiciona o item (e não envia a ficha inteira); Cancelar fecha sem guardar.
 */
export function EntryBox({ label, addLabel, updateLabel, editing, error, full, onAdd, onCancel, children }: {
  label: string; addLabel: string; updateLabel: string; editing: boolean; error?: string; full: boolean; onAdd: () => void; onCancel: () => void; children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>('input:not([readonly]), select:not(:disabled)')?.focus();
  }, []);
  return (
    <div ref={box} className="people-form__entry" role="group" aria-label={label}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && event.target instanceof HTMLInputElement) { event.preventDefault(); onAdd(); }
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onCancel(); }
      }}>
      {children}
      {error && <p className="panel-error" role="alert">{error}</p>}
      {full && <p className="panel-note">Limite de itens atingido. Remova um item para adicionar outro.</p>}
      <div className="people-form__entry-actions">
        <Button action={editing ? 'confirm' : 'add'} onClick={onAdd} isDisabled={full}>{editing ? updateLabel : addLabel}</Button>
        <Button action="cancel" onClick={onCancel}>{editing ? 'Cancelar edição' : 'Cancelar'}</Button>
      </div>
    </div>
  );
}

/**
 * Profissão ou etiquetas: escolher entre as já usadas ou digitar uma nova. Enter, vírgula ou sair do campo adiciona; o que está sendo
 * digitado nunca se perde ao salvar.
 */
export function LabelField({ label, hint, chosen, known, editable, onChange }: {
  label: string; hint: string; chosen: readonly string[]; known: readonly string[]; editable: boolean; onChange: (names: string[]) => void;
}) {
  const [text, setText] = useState('');
  const id = useId();
  const full = chosen.length >= LAW_PERSON_LIST_MAX;
  // Vírgula e barra separam: colar "Plantão, Perícia" adiciona as duas.
  const add = (typed: string) => {
    setText('');
    onChange(typed.split(/[,|]/).reduce<string[]>((names, name) => withLabel(names, name, known), [...chosen]).slice(0, LAW_PERSON_LIST_MAX));
  };
  return (
    <Section title={label} empty={editable ? undefined : 'Não informado.'} count={chosen.length}>
      {chosen.length > 0 && (
        <ul className="people-labels" aria-label={`${label}: escolhidas`}>
          {chosen.map((name) => (
            <li key={name}>{name}
              {editable && <button type="button" aria-label={`Remover ${name}`} onClick={() => onChange(chosen.filter((other) => other !== name))}>×</button>}
            </li>
          ))}
        </ul>
      )}
      {editable && !full && (
        <label>Adicionar
          <input type="text" list={id} value={text} maxLength={LAW_PERSON_LABEL_MAX_LENGTH} placeholder={hint} aria-label={`Adicionar em ${label}`}
            onChange={(event) => { if (/[,|]/.test(event.target.value)) add(event.target.value); else setText(event.target.value); }}
            onKeyDown={(event) => { if (event.key === 'Enter' && text.trim()) { event.preventDefault(); add(text); } }}
            onBlur={() => { if (text.trim()) add(text); }} />
          <datalist id={id}>{known.filter((name) => !chosen.includes(name)).map((name) => <option key={name} value={name} />)}</datalist>
        </label>
      )}
      {full && editable && <p className="panel-note">Limite de {LAW_PERSON_LIST_MAX} atingido. Remova uma para adicionar outra.</p>}
    </Section>
  );
}

/** Itens já adicionados, um por linha. */
export function EntryItems({ label, children }: { label: string; children: ReactNode }) {
  return <ul className="people-form__list" aria-label={label}>{children}</ul>;
}

export function EntryItem({ name, children, editable, error, primary, onPrimary, onEdit, onRemove }: {
  name: string; children: ReactNode; editable: boolean; error?: string; primary?: boolean; onPrimary?: () => void; onEdit: () => void; onRemove: () => void;
}) {
  return (
    <li className="people-form__list-item" role="group" aria-label={name}>
      <span className="people-form__list-text">{children}{primary ? <span className="people-form__badge"> Principal</span> : null}</span>
      {editable && (
        <span className="people-form__list-actions">
          {onPrimary && !primary && <button type="button" className="fs-btn act-mark act-sm" aria-label={`Tornar ${name} principal`} onClick={onPrimary}>Tornar principal</button>}
          <button type="button" className="fs-btn act-edit act-sm act-only" title={`Editar ${name.toLowerCase()}`} aria-label={`Editar ${name.toLowerCase()}`} onClick={onEdit} />
          <button type="button" className="fs-btn act-delete act-sm act-only" title={`Remover ${name.toLowerCase()}`} aria-label={`Remover ${name.toLowerCase()}`} onClick={onRemove} />
        </span>
      )}
      {error && <p className="panel-error people-form__list-error">{error}</p>}
    </li>
  );
}

