'use client';

import type { LawExpeditionTemplate, LawSectorMoveAct } from '@fokus/contracts';
import { Button, Icon, LoadingState, PageShell, StateCard, useConfirm } from '@fokus/ui';
import { useQuery } from '@tanstack/react-query';
import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react';
import { LawApiError } from '../../../../lib/law-api';
import { lawQuery, useWorkspaces } from '../../../../lib/law-query';
import { useDebouncedValue } from '../../../../lib/use-debounced-value';
import { FloatingMenu } from '../../../floating-menu';
import { useLawSession } from '../../../session-context';
import { blankAct, destinationOf, draftOfAct, saveActs, useActs, withAct, withoutAct, type ActDraft, type ActRules } from '../../../tasks/act-catalog';
import '../../../tasks/tasks.css';
import './acts.css';

const failures: Record<string, string> = {
  invalid_acts: 'Confira o nome: já existe um ato igual na lista.',
  act_is_state: 'Concluso é a situação de quem já está no gabinete. O ato é "Conclusão".',
  movement_repeated: 'Um destes movimentos do CNJ já vale por outro ato. Cada movimento pertence a um ato só.',
  sector_not_found: 'O setor escolhido não está mais ativo. Atualize a página.',
  expedition_template_not_found: 'O modelo escolhido não está mais ativo. Atualize a página.',
  permission_denied: 'Somente a chefia e o administrador alteram os atos.',
};
const failureOf = (error: unknown): string => (error instanceof LawApiError ? failures[error.code] : undefined) ?? 'Não foi possível salvar. Tente novamente.';
const NEW = Symbol('novo ato');
type Template = Pick<LawExpeditionTemplate, 'id' | 'name' | 'status'>;

export function ActsWorkspace() {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('work.catalog.manage'));
  const [open, setOpen] = useState<string | typeof NEW | null>(null);
  return (
    <PageShell className="tasks acts">
      <header className="tasks-heading acts-heading">
        <div>
          <h1>Atos</h1>
          <p>O que acontece no processo e dá início ao trabalho. Cada ato leva o processo a um setor e sugere um modelo de expedição.</p>
        </div>
        {allowed && <Button action="create" onClick={() => setOpen(NEW)}>Novo ato</Button>}
      </header>
      {allowed ? <ActsBoard open={open} setOpen={setOpen} /> : (
        <StateCard title="Sem permissão para configurar os atos">
          <p>Somente a chefia e o administrador incluem, alteram ou excluem atos.</p>
        </StateCard>
      )}
    </PageShell>
  );
}

function ActsBoard({ open, setOpen }: { open: string | typeof NEW | null; setOpen: (next: string | null) => void }) {
  const confirm = useConfirm();
  const query = useActs();
  const spaces = useWorkspaces();
  const spaceId = spaces.data?.[0]?.id ?? '';
  const templatesQuery = useQuery({ ...lawQuery<Template[]>(`/workspaces/${encodeURIComponent(spaceId)}/expedition-templates`), enabled: Boolean(spaceId) });
  const [notice, setNotice] = useState('');
  const [problem, setProblem] = useState('');
  const rules = query.data;
  if (!rules) {
    return query.isError ? <p className="panel-error" role="alert">Não foi possível carregar os atos.</p> : <LoadingState variant="lines" label="Carregando os atos…" count={5} />;
  }
  const { acts, sectors } = rules;
  const templates = (templatesQuery.data ?? []).filter((item) => item.status === 'active');
  const sectorName = (id: string | null) => sectors.find((sector) => sector.id === id)?.name;

  async function remove(item: LawSectorMoveAct) {
    const uses = item.uses ? ` As expedições que nasceram dele (${item.uses}) continuam como estão.` : '';
    if (!await confirm({ title: `Excluir o ato ${item.act}?`, message: `Ele sai da lista de novas expedições e deixa de mover processos.${uses}`, confirmLabel: 'Excluir', tone: 'danger' })) return;
    setNotice(''); setProblem('');
    try { await saveActs(withoutAct(acts, item.act)); setOpen(null); setNotice(`Ato ${item.act} excluído.`); }
    catch (error) { setProblem(failureOf(error)); }
  }
  const editor = (item: LawSectorMoveAct | null) => (
    <li className="acts-editor">
      <ActEditor key={item?.act ?? ''} item={item} rules={rules} templates={templates}
        onClose={() => setOpen(null)} onSaved={(name) => { setOpen(null); setProblem(''); setNotice(`Ato ${name} salvo.`); }} />
    </li>
  );
  return (
    <>
      {notice && <p className="panel-note" role="status">{notice}</p>}
      {problem && <p className="panel-error" role="alert">{problem}</p>}
      <div className="acts-board" data-editing={open !== null || undefined}>
        <ul className="acts-list" aria-label="Atos da unidade">
          <li className="acts-head" aria-hidden="true"><span>Ato</span><span>Leva o processo para</span><span>Modelo sugerido</span><span>CNJ</span></li>
          {open === NEW && editor(null)}
          {acts.map((item) => {
            const destination = sectorName(destinationOf(item));
            const suggested = templates.find((template) => template.id === item.templateId)?.name;
            const total = item.movements.length;
            return (
              <Fragment key={item.act}>
                <li className="acts-row" aria-current={open === item.act || undefined}>
                  <b className="acts-name">{item.act}</b>
                  <span className="acts-sector" data-moves={Boolean(destination)} data-lost={item.sectorArchived || undefined}>
                    <span className="visually-hidden">Leva o processo para: </span>{destination ?? (item.sectorArchived ? 'Setor arquivado' : 'Não move')}
                  </span>
                  <span className="acts-template"><span className="acts-key">Sugere: </span>{suggested ?? <i>Nenhum modelo</i>}</span>
                  <span className="acts-cnj" title={item.movements.map((movement) => movement.name ?? movement.code).join(', ') || undefined}>
                    {total ? <>{total}<span className="acts-key"> {total === 1 ? 'movimento' : 'movimentos'} do CNJ</span></> : <i>Sem vínculo</i>}
                  </span>
                  <FloatingMenu label={`Ações de ${item.act}`} triggerClassName="acts-more" triggerContent={<Icon name="ellipsis" />}
                    menuClassName="acts-menu" menuRole="dialog" menuWidth={180} panelLabel={`Ações de ${item.act}`}>
                    {({ close }) => <>
                      <Button action="edit" onClick={() => { close(); setNotice(''); setOpen(item.act); }}>Editar</Button>
                      {acts.length > 1 && <Button action="delete" onClick={() => { close(); void remove(item); }}>Excluir</Button>}
                    </>}
                  </FloatingMenu>
                </li>
                {open === item.act && editor(item)}
              </Fragment>
            );
          })}
        </ul>
      </div>
    </>
  );
}

function ActEditor({ item, rules, templates, onClose, onSaved }: {
  item: LawSectorMoveAct | null; rules: ActRules; templates: readonly Template[]; onClose: () => void; onSaved: (name: string) => void;
}) {
  const [draft, setDraft] = useState<ActDraft>(() => (item ? draftOfAct(item) : blankAct));
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const nameField = useRef<HTMLInputElement>(null);
  useEffect(() => { nameField.current?.focus(); }, []);
  const change = (patch: Partial<ActDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const typed = search.trim();
  const term = useDebouncedValue(typed, 250);
  const searchable = term.length >= 2 && typed.length >= 2;
  const found = useQuery({ ...lawQuery<{ items: Array<{ code: number; name: string }> }>(`/cnj-tables/movement/search?q=${encodeURIComponent(term)}`), enabled: searchable });
  const chosen = new Set(draft.movements.map((movement) => movement.code));
  const results = searchable ? (found.data?.items ?? []).filter((movement) => !chosen.has(movement.code)) : [];
  const ownerOf = (code: number) => rules.acts.find((other) => other.act !== item?.act && other.movements.some((movement) => movement.code === code))?.act;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.act.trim()) { setProblem('Informe o nome do ato.'); nameField.current?.focus(); return; }
    setSaving(true); setProblem('');
    try { await saveActs(withAct(rules.acts, item?.act ?? null, draft)); onSaved(draft.act.trim()); }
    catch (error) { setProblem(failureOf(error)); setSaving(false); }
  }
  return (
    <form className="acts-form" aria-label={item ? `Editar ${item.act}` : 'Novo ato'} onSubmit={(event) => void submit(event)}>
      <h2>{item?.act ?? 'Novo ato'}</h2>
      <label>Nome do ato
        <input ref={nameField} value={draft.act} maxLength={120} autoComplete="off" onChange={(event) => change({ act: event.target.value })} />
      </label>
      <label>Leva o processo para
        <select value={draft.sectorId} onChange={(event) => change({ sectorId: event.target.value })}>
          <option value="">Não move o processo</option>
          {rules.sectors.map((sector) => <option key={sector.id} value={sector.id}>{sector.name}</option>)}
        </select>
      </label>
      {item?.sectorArchived && !draft.sectorId && <p className="panel-error">O setor deste ato foi arquivado. Ele não move o processo até você escolher outro.</p>}
      <label>Modelo sugerido
        <select value={templates.some((template) => template.id === draft.templateId) ? draft.templateId : ''} onChange={(event) => change({ templateId: event.target.value })}>
          <option value="">Nenhum modelo</option>
          {templates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}
        </select>
      </label>
      <fieldset className="acts-movements">
        <legend>Movimentos do CNJ que valem como este ato</legend>
        {draft.movements.length > 0 && <ul className="acts-chips" aria-label="Movimentos escolhidos">
          {draft.movements.map((movement) => (
            <li key={movement.code}>{movement.name ?? `Código ${movement.code}`}
              <button type="button" aria-label={`Retirar ${movement.name ?? movement.code}`}
                onClick={() => change({ movements: draft.movements.filter((other) => other.code !== movement.code) })}><Icon name="x" /></button>
            </li>
          ))}
        </ul>}
        <input type="search" value={search} placeholder="Buscar por nome ou código" aria-label="Buscar movimento do CNJ" autoComplete="off" onChange={(event) => setSearch(event.target.value)} />
        {searchable && (found.isError ? <p className="panel-error">Não foi possível buscar os movimentos.</p>
          : found.data && results.length === 0 ? <p className="panel-note">Nenhum movimento encontrado.</p> : null)}
        {results.length > 0 && <ul className="acts-results" aria-label="Movimentos encontrados">
          {results.map((movement) => {
            const owner = ownerOf(movement.code);
            return <li key={movement.code}><button type="button" disabled={Boolean(owner)} onClick={() => { change({ movements: [...draft.movements, movement] }); setSearch(''); }}>
              {movement.code} · {movement.name}{owner && <small>Já vale por {owner}</small>}</button></li>;
          })}
        </ul>}
      </fieldset>
      {item && item.uses > 0 && <p className="panel-note">Usado em {item.uses} {item.uses === 1 ? 'expedição' : 'expedições'}. Mudar o nome não altera as que já existem.</p>}
      {problem && <p className="panel-error" role="alert">{problem}</p>}
      <div className="acts-actions">
        <Button action="cancel" onClick={onClose}>Cancelar</Button>
        <Button action="confirm" type="submit" isDisabled={saving}>Salvar</Button>
      </div>
    </form>
  );
}
