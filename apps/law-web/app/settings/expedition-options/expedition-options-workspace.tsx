'use client';

import Button from '@atlaskit/button/default/button';
import { PageShell } from '@fokus/ui';
import { FloatingMenu } from '../../floating-menu';
import { useState, type FormEvent } from 'react';
import { useLawSession } from '../../session-context';
import {
  addExpeditionOption,
  removeExpeditionOption,
  renameExpeditionOption,
  useExpeditionOptionCatalog,
  type ExpeditionOptionKind,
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
        <p>Opções usadas no cadastro de expedição. Demonstração sintética: as alterações ficam só nesta sessão do navegador.</p>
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
  const catalog = useExpeditionOptionCatalog();
  const [tab, setTab] = useState<ExpeditionOptionKind>('origin');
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
          ? <OptionList kind="origin" title={titles.origin} items={catalog.origins} />
          : <OptionList kind="determination" title={titles.determination} items={catalog.determinations} />}
      </div>
    </div>
  );
}

type OptionListProps = {
  kind: ExpeditionOptionKind;
  title: string;
  items: readonly string[];
};

function OptionList({ kind, title, items }: OptionListProps) {
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function add(event: FormEvent) {
    event.preventDefault();
    const result = addExpeditionOption(kind, draft);
    if (!result.ok) { setError(result.error); setNotice(null); return; }
    setDraft('');
    setError(null);
    setNotice(`${title} incluída.`);
  }

  function beginEdit(value: string) {
    setEditing(value);
    setEditValue(value);
    setError(null);
    setNotice(null);
  }

  function saveEdit(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const result = renameExpeditionOption(kind, editing, editValue);
    if (!result.ok) { setError(result.error); setNotice(null); return; }
    setEditing(null);
    setEditValue('');
    setError(null);
    setNotice(`${title} alterada.`);
  }

  function remove(value: string) {
    const result = removeExpeditionOption(kind, value);
    if (!result.ok) { setError(result.error); setNotice(null); return; }
    if (editing === value) { setEditing(null); setEditValue(''); }
    setError(null);
    setNotice(`${title} excluída.`);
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
                  <Button type="submit" appearance="primary">Salvar</Button>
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
        <Button type="submit" appearance="primary">Incluir</Button>
      </form>
      {error && <p className="panel-error" role="alert">{error}</p>}
      {notice && <p className="panel-note" role="status">{notice}</p>}
    </section>
  );
}
