'use client';

/** Hooks e peças de apresentação da ficha de contato, separados do formulário (REI-777). */
import Button from '../action-button';
import { type LawPerson, type LawPersonDetail, type LawPersonDocumentType, type LawPersonProcesses } from '@fokus/contracts';
import { useEffect, useState, type ReactNode } from 'react';
import { lawGet } from '../../lib/law-api';

/** Só os dígitos de um telefone formatado, mantendo o "+" do número estrangeiro. */
export const phoneDigitsOf = (value: string) => `${value.trim().startsWith('+') ? '+' : ''}${value.replace(/\D/g, '')}`;

type ProcessesView = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; data: LawPersonProcesses };

/** Processos em que a pessoa atua (REI-742); o sigilo já vem aplicado pela API. */
export function usePersonProcesses(personId: string | null): ProcessesView {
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
export function companyChoices(companies: Companies, selected: readonly string[]): Array<{ id: string; name: string }> {
  const options = new Map(companies.list.map((company) => [company.id, companyName(company)]));
  for (const id of selected) if (id && !options.has(id)) options.set(id, companies.names.get(id) ?? id);
  return [...options].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export function Section({ title, children, empty, count, add, addLabel }: {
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
export function EntryBox({ label, addLabel, updateLabel, editing, error, full, onAdd, onCancel, children }: {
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
          {onPrimary && !primary && <button type="button" className="people-form__add" aria-label={`Tornar ${name} principal`} onClick={onPrimary}>Tornar principal</button>}
          <button type="button" className="people-form__add" aria-label={`Editar ${name.toLowerCase()}`} onClick={onEdit}>Editar</button>
          <button type="button" className="people-form__remove" aria-label={`Remover ${name.toLowerCase()}`} onClick={onRemove}>Remover</button>
        </span>
      )}
      {error && <p className="panel-error people-form__list-error">{error}</p>}
    </li>
  );
}

export function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className="people-form__remove" aria-label={label} onClick={onClick}>Remover</button>;
}
