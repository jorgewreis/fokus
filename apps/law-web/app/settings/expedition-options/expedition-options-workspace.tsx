'use client';

import Button from '@atlaskit/button/default/button';
import { PageShell } from '@fokus/ui';
import { FloatingMenu } from '../../floating-menu';
import { useEffect, useState, type FormEvent } from 'react';
import type { LawWorkSpaceSummary } from '@fokus/contracts';
import { lawGet } from '../../../lib/law-api';
import { useLawSession } from '../../session-context';
import {
  saveExpeditionOptions,
  useExpeditionOptionCatalog,
  withAddedOption,
  withoutOption,
  withRenamedOption,
  type ExpeditionOptionKind,
  type ExpeditionOptionState,
  type OptionListResult,
} from '../../tasks/expedition-option-catalog';
import '../../tasks/tasks.css';
import './expedition-options.css';
import { StreamIcon } from '../../stream-icon';

const titles: Record<ExpeditionOptionKind, string> = {
  origin: 'Origem',
  determination: 'Determinação',
};

export function ExpeditionOptionsWorkspace() {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('work.catalog.manage'));
  return (
    <PageShell className="tasks expedition-options">
      <header className="tasks-heading">
        <h1>Origem e determinação</h1>
        <p>Opções usadas no cadastro de expedição. As alterações ficam salvas na unidade e valem para todos que criam expedições.</p>
      </header>
      {allowed ? <OptionsBoard /> : (
        <section className="route-state fs-card" role="status">
          <h2>Sem permissão para configurar as opções</h2>
          <p>Somente a chefia e o administrador incluem, alteram ou excluem origem e determinação.</p>
        </section>
      )}
    </PageShell>
  );
}

function OptionsBoard() {
  const [spaceId, setSpaceId] = useState('');
  const [spaceFailed, setSpaceFailed] = useState(false);
  useEffect(() => {
    let active = true;
    lawGet<LawWorkSpaceSummary[]>('/workspaces').then(
      (spaces) => { if (active) { if (spaces[0]) setSpaceId(spaces[0].id); else setSpaceFailed(true); } },
      () => { if (active) setSpaceFailed(true); },
    );
    return () => { active = false; };
  }, []);
  const state = useExpeditionOptionCatalog(spaceId);
  const [tab, setTab] = useState<ExpeditionOptionKind>('origin');
  const catalog = state.catalog;
  if (spaceFailed || state.status === 'failed') {
    return <p className="panel-error" role="alert">Não foi possível carregar as opções de origem e determinação.</p>;
  }
  if (!spaceId || state.status === 'loading') return <p className="panel-note" role="status">Carregando as opções…</p>;
  return (
    <div className="expedition-options">
      <div className="expedition-options__tabs" role="tablist" aria-label="Tipo de opção">
        <button type="button" role="tab" id="tab-origin" aria-selected={tab === 'origin'} aria-controls="panel-origin"
          onClick={() => setTab('origin')}>Atos de origem</button>
        <button type="button" role="tab" id="tab-determination" aria-selected={tab === 'determination'} aria-controls="panel-determination"
          onClick={() => setTab('determination')}>Determinações</button>
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'origin'
          ? <OptionList kind="origin" title={titles.origin} items={catalog.origins} spaceId={spaceId} state={state} />
          : <OptionList kind="determination" title={titles.determination} items={catalog.determinations} spaceId={spaceId} state={state} />}
      </div>
    </div>
  );
}

type OptionListProps = {
  kind: ExpeditionOptionKind;
  title: string;
  items: readonly string[];
  spaceId: string;
  state: ExpeditionOptionState;
};

function OptionList({ kind, title, items, spaceId, state }: OptionListProps) {
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  /** Grava a lista nova no servidor; só mostra o resultado depois da resposta. */
  async function persist(result: OptionListResult, done: string): Promise<boolean> {
    if (!result.ok) { setError(result.error); setNotice(null); return false; }
    setSaving(true);
    try {
      state.replace(await saveExpeditionOptions(spaceId, kind, result.list));
      setError(null);
      setNotice(done);
      return true;
    } catch {
      setError('Não foi possível salvar. Tente novamente.');
      setNotice(null);
      return false;
    } finally { setSaving(false); }
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    if (await persist(withAddedOption(items, draft), `${title} incluída.`)) setDraft('');
  }

  function beginEdit(value: string) {
    setEditing(value);
    setEditValue(value);
    setError(null);
    setNotice(null);
  }

  async function saveEdit(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    if (await persist(withRenamedOption(items, editing, editValue), `${title} alterada.`)) { setEditing(null); setEditValue(''); }
  }

  async function remove(value: string) {
    if (await persist(withoutOption(items, value), `${title} excluída.`) && editing === value) { setEditing(null); setEditValue(''); }
  }

  return (
    <section className="expedition-options__panel" aria-label={title}>
      <ol className="expedition-options__list" aria-label={`Opções de ${title.toLowerCase()}`}>
        {items.map((item) => (
          <li key={item}>
            {editing === item ? (
              <form className="expedition-options__edit" onSubmit={saveEdit}>
                <label>
                  Novo texto
                  <input value={editValue} maxLength={120} aria-label={`Novo texto de ${item}`}
                    onChange={(event) => setEditValue(event.target.value)} />
                </label>
                <div className="expedition-options__actions">
                  <Button type="submit" appearance="primary" isDisabled={saving}>Salvar</Button>
                  <Button appearance="subtle" onClick={() => { setEditing(null); setEditValue(''); }}>Cancelar</Button>
                </div>
              </form>
            ) : (
              <>
                <span>{item}</span>
                <FloatingMenu label={`Ações de ${item}`} triggerClassName="expedition-options__trigger" triggerContent={<StreamIcon name="Navigation-Menu-Horizontal--Streamline-Ultimate.png" />}
                  menuClassName="expedition-options__menu-list" menuRole="dialog" menuWidth={180} panelLabel={`Ações de ${item}`}>
                  {({ close }) => <>
                    <Button onClick={() => { close(); beginEdit(item); }}>Alterar</Button>
                    <Button appearance="subtle" onClick={() => { close(); remove(item); }}>Excluir</Button>
                  </>}
                </FloatingMenu>
              </>
            )}
          </li>
        ))}
      </ol>
      <form className="expedition-options__add" onSubmit={add}>
        <label>
          Nova {title.toLowerCase()}
          <input value={draft} maxLength={120} aria-label={`Nova ${title.toLowerCase()}`}
            onChange={(event) => setDraft(event.target.value)} />
        </label>
        <Button type="submit" appearance="primary" isDisabled={saving}>Incluir</Button>
      </form>
      {error && <p className="panel-error" role="alert">{error}</p>}
      {notice && <p className="panel-note" role="status">{notice}</p>}
    </section>
  );
}
