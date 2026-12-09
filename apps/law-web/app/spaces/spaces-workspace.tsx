'use client';

import { TypeMovements } from './type-movements';
import Button from '@atlaskit/button/default/button';
import { EmptyState, PageShell } from '@fokus/ui';
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';
import { useLawSession } from '../session-context';
import { Count, percent, stagger } from '../analytics/charts';
import { plural } from '../tasks/format';
import type { LawFieldCondition } from '@fokus/contracts';
import { ConditionEditor, describeCondition, FieldFormPreview } from './field-condition';
import { StreamIcon } from '../stream-icon';

type Stage = { id: string; code: string; name: string; category: string; position: number; terminal: boolean; itemCount: number };
type Configuration = {
  version: number;
  workflows: Array<{ id: string; code: string; name: string; stages: Stage[]; transitions: Array<{ code: string; fromStageId: string; toStageId: string; name: string }> }>;
  itemTypes: Array<{ id: string; code: string; name: string; workflowId: string; requiresAssignee: boolean; requiresDueDate: boolean; status: string; itemCount: number }>;
  customFields: Array<{ id: string; code: string; name: string; fieldType: string; isRequired: boolean; moment: 'create' | 'complete'; visibleWhen: LawFieldCondition | null; status: string; options: Array<{ code: string; label: string }>; itemTypeIds: string[] }>;
  versions: Array<{ number: number; action: string; resourceType: string; resourceId: string; summary: Record<string, unknown>; actorSubject: string; createdAt: string }>;
};
type Space = { id: string; code: string; name: string };

const fieldTypeNames: Record<string, string> = {
  text: 'Texto', integer: 'Número inteiro', decimal: 'Número decimal', date: 'Data', boolean: 'Sim ou não',
  single_select: 'Escolha única', multi_select: 'Escolha múltipla',
};
/** Tipos do modelo inicial: exigidos pela criação de expedições e tarefas, não podem ser arquivados. */
const presetTypeCodes = ['task', 'expedition', 'determination'];
const categoryNames: Record<string, string> = { open: 'Aberta', active: 'Em andamento', completed: 'Concluída', cancelled: 'Cancelada' };

const failureMessages: Record<string, string> = {
  permission_denied: 'Seu perfil não permite alterar a configuração.',
  stage_code_taken: 'Já existe uma etapa com este código neste fluxo.',
  item_type_code_taken: 'Já existe um tipo de item com este código.',
  item_type_in_use: 'Este tipo tem itens e não pode ser arquivado.',
  field_code_taken: 'Já existe um campo com este código.',
  not_found: 'O item de configuração não existe mais.',
};

const messageFor = (error: unknown): string => {
  if (!(error instanceof LawApiError)) return 'Não foi possível concluir. Tente novamente.';
  return failureMessages[error.code] ?? 'Não foi possível salvar. Confira os campos e tente novamente.';
};

async function load(): Promise<{ space: Space; configuration: Configuration } | null> {
  const space = (await lawGet<Space[]>('/workspaces'))[0];
  if (!space) return null;
  const configuration = await lawGet<Configuration>(`/workspaces/${encodeURIComponent(space.id)}/configuration`);
  return { space, configuration };
}

export function SpacesWorkspace() {
  const { authorization } = useLawSession();
  const canManage = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('work.catalog.manage'));
  const canRead = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('work.read'));
  return (
    <PageShell className="tasks spaces">
      <header className="tasks-heading">
        <h1>Espaços e etapas</h1>
        <p>Etapas, tipos de item e campos personalizados. Cada alteração cria uma nova versão; itens em andamento não mudam.</p>
      </header>
      {canRead ? <Configure canManage={canManage} /> : (
        <section className="route-state fs-card" role="status">
          <h2>Sem permissão para ver a configuração</h2>
          <p>Somente perfis com acesso ao quadro de expedições veem a configuração do espaço.</p>
        </section>
      )}
    </PageShell>
  );
}

function Configure({ canManage }: { canManage: boolean }) {
  const [data, setData] = useState<{ space: Space; configuration: Configuration } | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((current) => current + 1), []);

  useEffect(() => {
    let active = true;
    load().then(
      (result) => { if (active) { setData(result); setFailed(false); } },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [version]);

  if (failed) {
    return (
      <section className="route-state fs-card" role="alert">
        <h2>Não foi possível carregar a configuração</h2>
        <Button onClick={reload}>Tentar novamente</Button>
      </section>
    );
  }
  if (data === undefined) return <section className="route-state fs-card" role="status"><h2>Carregando configuração…</h2></section>;
  if (data === null) return <EmptyState title="Nenhum espaço de trabalho ativo"><p>A unidade ainda não tem um espaço de Gestão de Expedições ativo.</p></EmptyState>;
  return <Sections space={data.space} configuration={data.configuration} canManage={canManage} onChanged={reload} />;
}

type Selection = { kind: 'stage' | 'type' | 'field'; id: string };
type Adding = null | 'stage' | 'type' | 'field';
type Row = { label: string; value: number; color: string; active?: boolean };

const stageColors: Record<string, string> = { open: '#B7BE7E', active: '#7F8F2A', completed: '#5F6D1A', cancelled: '#B0463A' };

function RowMenu({ label, items }: { label: string; items: Array<{ label: string; onSelect: () => void; disabled?: boolean; danger?: boolean }> }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="spaces-menu" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
      onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false); }}>
      <button type="button" className="spaces-dots" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)}><StreamIcon name="Navigation-Menu-Horizontal--Streamline-Ultimate.png" /></button>
      {open ? (
        <div className="spaces-menu__list" role="menu" aria-label={label}>
          {items.map((item) => (
            <button key={item.label} type="button" role="menuitem" disabled={item.disabled} className={item.danger ? 'is-danger' : undefined}
              onClick={() => { setOpen(false); item.onSelect(); }}>{item.label}</button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Kpis({ cards }: { cards: Array<{ title: string; value: number | string; unit?: string; hint: string }> }) {
  return (
    <div className="spaces-summary__kpis">
      {cards.map((card, index) => (
        <article key={card.title} className="spaces-kpi" style={stagger(index)}>
          <h2>{card.title}</h2>
          <p className={typeof card.value === 'number' ? 'spaces-kpi__num' : 'spaces-kpi__num spaces-kpi__num--text'}>
            {typeof card.value === 'number' ? <Count value={card.value} /> : card.value}
            {card.unit ? <span className="spaces-kpi__unit">{card.unit}</span> : null}
          </p>
          <p className="spaces-kpi__hint">{card.hint}</p>
        </article>
      ))}
    </div>
  );
}

function Distribution({ title, subtitle, rows }: { title: string; subtitle: string; rows: Row[] }) {
  const max = Math.max(1, ...rows.map((row) => row.value));
  return (
    <section className="spaces-card" style={stagger(4)} aria-label={title}>
      <header className="spaces-card__head"><div><h2>{title}</h2><p>{subtitle}</p></div></header>
      <ul className="spaces-bars">
        {rows.map((row) => (
          <li key={row.label} className={row.active ? 'is-active' : undefined}>
            <span className="spaces-bars__label">{row.label}</span>
            <span className="spaces-bars__track"><i style={{ width: `${percent(row.value, max)}%`, background: row.color }} /></span>
            <span className="spaces-bars__value">{row.value}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Timeline({ versions }: { versions: Configuration['versions'] }) {
  return (
    <section className="spaces-card" style={stagger(3)} aria-labelledby="versions-heading">
      <header className="spaces-card__head"><div><h2 id="versions-heading">Versões da configuração</h2><p>Histórico de alterações; nada é editado depois de publicado</p></div></header>
      {versions.length === 0 ? <p className="spaces-muted">Ainda não há alterações registradas.</p> : (
        <ol className="spaces-timeline">
          {versions.slice(0, 8).map((item, index) => (
            <li key={item.number} className={index === 0 ? 'is-current' : undefined}>
              <b>Versão {item.number}</b> · {item.action} em {item.resourceType}
              <small>{new Date(item.createdAt).toLocaleString('pt-BR', { timeZone: 'America/Bahia' })} · {item.actorSubject}</small>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Sections({ space, configuration, canManage, onChanged }: {
  space: Space; configuration: Configuration; canManage: boolean; onChanged: () => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [picked, setPicked] = useState<Selection | null>(null);
  const [adding, setAdding] = useState<Adding>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftMoment, setDraftMoment] = useState<'create' | 'complete'>('complete');
  const [draftCondition, setDraftCondition] = useState<LawFieldCondition | null>(null);
  const [draftType, setDraftType] = useState('text');
  const [sample, setSample] = useState<Record<string, unknown>>({});

  async function run(action: () => Promise<unknown>): Promise<boolean> {
    setSaving(true);
    setProblem(null);
    try {
      await action();
      onChanged();
      return true;
    } catch (error) {
      setProblem(messageFor(error));
      return false;
    } finally {
      setSaving(false);
    }
  }

  const base = `/workspaces/${encodeURIComponent(space.id)}`;
  const disabled = !canManage || saving;
  const stages = configuration.workflows.flatMap((workflow) => workflow.stages.map((stage) => ({ stage, workflow })));
  const types = configuration.itemTypes.filter((type) => type.status === 'active');
  const fields = configuration.customFields.filter((field) => field.status === 'active');
  const items = stages.reduce((sum, entry) => sum + entry.stage.itemCount, 0);
  const busiest = stages.reduce<Stage | null>((top, entry) => (entry.stage.itemCount > (top?.itemCount ?? 0) ? entry.stage : top), null);

  const fallback: Selection | null = stages[0] ? { kind: 'stage', id: stages[0].stage.id } : types[0] ? { kind: 'type', id: types[0].id } : fields[0] ? { kind: 'field', id: fields[0].id } : null;
  const exists = (selection: Selection) =>
    (selection.kind === 'stage' && stages.some((entry) => entry.stage.id === selection.id))
    || (selection.kind === 'type' && types.some((type) => type.id === selection.id))
    || (selection.kind === 'field' && fields.some((field) => field.id === selection.id));
  const selection = picked && exists(picked) ? picked : fallback;
  const choose = (next: Selection) => { setPicked(next); setAdding(null); };
  const isOn = (kind: Selection['kind'], id: string) => selection?.kind === kind && selection.id === id;

  const stageEntry = selection?.kind === 'stage' ? stages.find((entry) => entry.stage.id === selection.id) : undefined;
  const typeEntry = selection?.kind === 'type' ? types.find((type) => type.id === selection.id) : undefined;
  const fieldEntry = selection?.kind === 'field' ? fields.find((field) => field.id === selection.id) : undefined;

  let kpis: Array<{ title: string; value: number | string; unit?: string; hint: string }> = [];
  let detail: ReactNode = null;
  let distribution: ReactNode = null;
  if (stageEntry) {
    const { stage, workflow } = stageEntry;
    kpis = [
      { title: 'Itens na etapa', value: stage.itemCount, unit: stage.itemCount === 1 ? 'item' : 'itens', hint: `${percent(stage.itemCount, items)}% dos ${items} itens do espaço` },
      { title: 'Posição no fluxo', value: stage.position, unit: `de ${workflow.stages.length}`, hint: workflow.name },
      { title: 'Categoria', value: categoryNames[stage.category] ?? stage.category, hint: stage.terminal ? 'etapa terminal' : 'não é etapa terminal' },
    ];
    detail = <StageDetail key={stage.id} stage={stage} total={workflow.stages.length} disabled={disabled}
      onRename={(name) => run(() => lawSend('PATCH', `${base}/stages/${encodeURIComponent(stage.id)}`, { name }))} />;
    distribution = <Distribution title="Itens por etapa" subtitle={`Distribuição em ${workflow.name}`}
      rows={workflow.stages.map((entry) => ({ label: entry.name, value: entry.itemCount, color: stageColors[entry.category] ?? '#B7BE7E', active: entry.id === stage.id }))} />;
  } else if (typeEntry) {
    const type = typeEntry;
    const workflow = configuration.workflows.find((item) => item.id === type.workflowId);
    const rules = Number(type.requiresAssignee) + Number(type.requiresDueDate);
    kpis = [
      { title: 'Itens do tipo', value: type.itemCount, unit: type.itemCount === 1 ? 'item' : 'itens', hint: `${percent(type.itemCount, types.reduce((sum, item) => sum + item.itemCount, 0))}% dos itens do espaço` },
      { title: 'Fluxo', value: workflow?.name ?? '—', hint: workflow ? `${plural(workflow.stages.length, 'etapa', 'etapas')}` : 'fluxo não encontrado' },
      { title: 'Regras de criação', value: rules, unit: rules === 1 ? 'regra' : 'regras', hint: 'responsável e prazo exigidos' },
    ];
    const locked = type.itemCount > 0 || presetTypeCodes.includes(type.code);
    detail = (
      <section className="spaces-card" style={stagger(2)} aria-label={`Tipo ${type.name}`}>
        <header className="spaces-card__head">
          <div><h2>{type.name} <code>{type.code}</code></h2><p>Regras do tipo de item</p></div>
          {canManage ? <RowMenu label={`Ações do tipo ${type.name}`} items={[{ label: locked ? 'Arquivar (tipo em uso ou do modelo inicial)' : 'Arquivar tipo', disabled: disabled || locked, danger: true,
            onSelect: () => { void run(() => lawSend('POST', `${base}/item-types/${encodeURIComponent(type.id)}/archive`)); } }]} /> : null}
        </header>
        <div className="spaces-rule"><span>Exige responsável</span>
          <input type="checkbox" className="spaces-switch" role="switch" aria-label={`Exige responsável: ${type.name}`} checked={type.requiresAssignee} disabled={disabled}
            onChange={(event) => { void run(() => lawSend('PATCH', `${base}/item-types/${encodeURIComponent(type.id)}`, { requiresAssignee: event.target.checked })); }} /></div>
        <div className="spaces-rule"><span>Exige prazo</span>
          <input type="checkbox" className="spaces-switch" role="switch" aria-label={`Exige prazo: ${type.name}`} checked={type.requiresDueDate} disabled={disabled}
            onChange={(event) => { void run(() => lawSend('PATCH', `${base}/item-types/${encodeURIComponent(type.id)}`, { requiresDueDate: event.target.checked })); }} /></div>
      </section>
    );
    distribution = <Distribution title="Itens por tipo" subtitle="Itens existentes de cada tipo ativo"
      rows={types.map((item) => ({ label: item.name, value: item.itemCount, color: item.id === type.id ? '#3B1F5C' : '#B7BE7E', active: item.id === type.id }))} />;
  } else if (fieldEntry) {
    const field = fieldEntry;
    const applied = configuration.itemTypes.filter((type) => field.itemTypeIds.includes(type.id));
    kpis = [
      { title: 'Tipos atendidos', value: applied.length, unit: applied.length === 1 ? 'tipo' : 'tipos', hint: 'em que o campo aparece' },
      { title: 'Preenchimento', value: field.isRequired ? 'Obrigatório' : 'Opcional', hint: field.moment === 'complete' ? 'ao concluir a tarefa' : 'ao criar a tarefa' },
      { title: 'Tipo do campo', value: fieldTypeNames[field.fieldType] ?? field.fieldType, hint: field.options.length ? plural(field.options.length, 'opção', 'opções') : 'sem lista de opções' },
    ];
    detail = (
      <section className="spaces-card" style={stagger(2)} aria-label={`Campo ${field.name}`}>
        <header className="spaces-card__head">
          <div><h2>{field.name} <code>{field.code}</code></h2><p>Campo personalizado</p></div>
          {canManage ? <RowMenu label={`Ações do campo ${field.name}`} items={[{ label: 'Arquivar campo', danger: true, disabled,
            onSelect: () => { void run(() => lawSend('POST', `${base}/custom-fields/${encodeURIComponent(field.id)}/archive`)); } }]} /> : null}
        </header>
        <div className="spaces-rule"><span>Pedido</span><span>{field.moment === 'complete' ? 'Ao concluir a tarefa' : 'Ao criar a tarefa'}</span></div>
        <div className="spaces-rule"><span>Aparece quando</span><span>{field.visibleWhen ? describeCondition(field.visibleWhen, fields.map((item) => ({ ...item }))) : 'sempre'}</span></div>
        <div className="spaces-rule"><span>Opções</span><span>{field.options.map((option) => option.label).join(', ') || '—'}</span></div>
        <div className="spaces-rule"><span>Aplica-se a</span><span className="spaces-chips">{applied.map((type) => <i key={type.id}>{type.name}</i>)}{applied.length === 0 ? '—' : null}</span></div>
      </section>
    );
  }

  const form = adding === 'stage' ? (
    <section className="spaces-card" aria-label="Nova etapa">
      <header className="spaces-card__head"><div><h2>Nova etapa</h2><p>Entra no fluxo como uma nova versão da configuração</p></div></header>
      <form className="spaces-form" onSubmit={(event) => submitForm(event, async (values) => {
        const workflowId = String(values.get('workflowId') ?? configuration.workflows[0]?.id ?? '');
        if (await run(() => lawSend('POST', `${base}/workflows/${encodeURIComponent(workflowId)}/stages`, { code: values.get('code'), name: values.get('name'), category: values.get('category') }))) setAdding(null);
      })}>
        <label>Código<input name="code" required pattern="[a-z][a-z0-9_]{1,79}" /></label>
        <label>Nome<input name="name" required maxLength={120} /></label>
        {configuration.workflows.length > 1
          ? <label>Fluxo<select name="workflowId">{configuration.workflows.map((workflow) => <option key={workflow.id} value={workflow.id}>{workflow.name}</option>)}</select></label>
          : null}
        <label>Categoria<select name="category" defaultValue="active"><option value="active">Em andamento</option><option value="open">Aberta</option></select></label>
        <Button type="submit" appearance="primary" isDisabled={disabled}>Adicionar etapa</Button>
        <Button onClick={() => setAdding(null)}>Cancelar</Button>
      </form>
    </section>
  ) : adding === 'type' ? (
    <section className="spaces-card" aria-label="Novo tipo de item">
      <header className="spaces-card__head"><div><h2>Novo tipo de item</h2><p>Define o fluxo e as regras de criação</p></div></header>
      <form className="spaces-form" onSubmit={(event) => submitForm(event, async (values) => {
        if (await run(() => lawSend('POST', `${base}/item-types`, {
          code: values.get('code'), name: values.get('name'), workflowId: values.get('workflowId'),
          requiresAssignee: values.get('requiresAssignee') === 'on', requiresDueDate: values.get('requiresDueDate') === 'on',
        }))) setAdding(null);
      })}>
        <label>Código<input name="code" required pattern="[a-z][a-z0-9_]{1,79}" /></label>
        <label>Nome<input name="name" required maxLength={120} /></label>
        <label>Fluxo<select name="workflowId">{configuration.workflows.map((workflow) => <option key={workflow.id} value={workflow.id}>{workflow.name}</option>)}</select></label>
        <label><span><input type="checkbox" name="requiresAssignee" /> Exige responsável</span></label>
        <label><span><input type="checkbox" name="requiresDueDate" /> Exige prazo</span></label>
        <Button type="submit" appearance="primary" isDisabled={disabled}>Criar tipo</Button>
        <Button onClick={() => setAdding(null)}>Cancelar</Button>
      </form>
    </section>
  ) : adding === 'field' ? (
    <section className="spaces-card" aria-label="Novo campo personalizado">
      <header className="spaces-card__head"><div><h2>Novo campo personalizado</h2><p>Escolha o tipo, o momento e a condição e/ou; a prévia mostra o formulário ao vivo</p></div></header>
      <div className="spaces-builder">
        <form className="spaces-form" onSubmit={(event) => submitForm(event, async (values) => {
          const options = String(values.get('options') ?? '').split('\n').map((line) => line.trim()).filter(Boolean)
            .map((line) => { const [code, ...label] = line.split(':'); return { code: code?.trim(), label: label.join(':').trim() }; });
          const itemTypeIds = values.getAll('itemTypeIds').map(String);
          if (await run(() => lawSend('POST', `${base}/custom-fields`, {
            code: values.get('code'), name: values.get('name'), fieldType: values.get('fieldType'),
            isRequired: values.get('isRequired') === 'on', options: options.length ? options : undefined, itemTypeIds,
            moment: draftMoment, visibleWhen: draftCondition,
          }))) { setAdding(null); setDraftCondition(null); setDraftName(''); setSample({}); }
        })}>
          <label>Código<input name="code" required pattern="[a-z][a-z0-9_]{1,79}" /></label>
          <label>Nome<input name="name" required maxLength={120} value={draftName} onChange={(event) => setDraftName(event.target.value)} /></label>
          <label>Tipo<select name="fieldType" value={draftType} onChange={(event) => setDraftType(event.target.value)}>{Object.entries(fieldTypeNames).map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select></label>
          <label>Quando pedir
            <select name="moment" value={draftMoment} onChange={(event) => { setDraftMoment(event.target.value as 'create' | 'complete'); setDraftCondition(null); }}>
              <option value="create">Ao criar a tarefa</option><option value="complete">Ao concluir a tarefa</option>
            </select>
          </label>
          <label>Opções (uma por linha, código:rótulo)<textarea name="options" rows={3} /></label>
          <fieldset><legend className="spaces-muted">Aplica-se a</legend>
            {types.map((type) => <label key={type.id}><span><input type="checkbox" name="itemTypeIds" value={type.id} /> {type.name}</span></label>)}
          </fieldset>
          <label><span><input type="checkbox" name="isRequired" /> Obrigatório quando aparecer</span></label>
          <fieldset className="spaces-condition"><legend className="spaces-muted">Pedir este campo quando</legend>
            <ConditionEditor value={draftCondition} onChange={setDraftCondition} disabled={disabled}
              fields={fields.filter((item) => (item.moment ?? 'create') === draftMoment || draftMoment === 'complete').map((item) => ({ ...item }))} />
          </fieldset>
          <Button type="submit" appearance="primary" isDisabled={disabled}>Criar campo</Button>
          <Button onClick={() => { setAdding(null); setDraftCondition(null); setSample({}); }}>Cancelar</Button>
        </form>
        <aside className="spaces-preview" aria-label="Prévia do formulário">
          <h3>{draftMoment === 'complete' ? 'Concluir tarefa' : 'Nova tarefa'}</h3>
          <p className="spaces-muted">Preencha como o servidor preencheria para ver quais campos aparecem.</p>
          <FieldFormPreview title={draftMoment === 'complete' ? 'Prévia de Concluir tarefa' : 'Prévia de Nova tarefa'}
            fields={[
              ...(draftMoment === 'complete' ? fields.filter((item) => (item.moment ?? 'create') === 'create').map((item) => ({ ...item, name: `${item.name} · da criação` })) : []),
              ...fields.filter((item) => (item.moment ?? 'create') === draftMoment).map((item) => ({ ...item })),
              { id: '__draft', name: draftName || 'Novo campo', fieldType: draftType, options: [] },
            ]}
            conditions={Object.fromEntries([...fields.map((item) => [item.id, item.visibleWhen] as const), ['__draft', draftCondition] as const])}
            values={sample} onChange={(fieldId, value) => setSample((current) => ({ ...current, [fieldId]: value }))} />
        </aside>
      </div>
    </section>
  ) : null;

  const open = (next: Adding) => { setAdding(next); setAddOpen(false); };

  return (
    <div className="spaces-layout">
      <div className="spaces-toolbar">
        <p className="spaces-muted">{space.name} · versão {configuration.version}{!canManage ? '. Somente leitura: alterar a configuração exige o perfil de chefia ou administrador.' : ''}</p>
        {canManage ? (
          <div className="spaces-menu" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setAddOpen(false); }}
            onKeyDown={(event) => { if (event.key === 'Escape') setAddOpen(false); }}>
            <button type="button" className="spaces-add" aria-haspopup="menu" aria-expanded={addOpen} onClick={() => setAddOpen((value) => !value)}>+ Adicionar <StreamIcon name="Arrow-Down-1--Streamline-Ultimate.png" /></button>
            {addOpen ? (
              <div className="spaces-menu__list" role="menu" aria-label="Adicionar">
                <button type="button" role="menuitem" onClick={() => open('stage')}>Nova etapa</button>
                <button type="button" role="menuitem" onClick={() => open('type')}>Novo tipo de item</button>
                <button type="button" role="menuitem" onClick={() => open('field')}>Novo campo personalizado</button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      {problem ? <p className="spaces-problem" role="alert">{problem}</p> : null}
      <p className="analytics__insight" style={stagger(0)}>
        {busiest && items > 0
          ? `A etapa “${busiest.name}” concentra ${percent(busiest.itemCount, items)}% dos ${items} itens do espaço. Itens em andamento não mudam quando a configuração é alterada.`
          : 'Ainda não há itens nas etapas. Alterações de configuração valem apenas para itens criados depois.'}
      </p>
      <div className="spaces-split">
        <nav className="spaces-nav" aria-label="Elementos da configuração">
          {configuration.workflows.map((workflow) => (
            <div key={workflow.id}>
              <p className="spaces-nav__group">Etapas · {workflow.name}</p>
              {workflow.stages.map((stage) => (
                <button key={stage.id} type="button" aria-current={isOn('stage', stage.id) ? 'true' : undefined} onClick={() => choose({ kind: 'stage', id: stage.id })}>
                  {stage.name}<span>{stage.itemCount}</span>
                </button>
              ))}
            </div>
          ))}
          <p className="spaces-nav__group">Tipos de item</p>
          {types.map((type) => (
            <button key={type.id} type="button" aria-current={isOn('type', type.id) ? 'true' : undefined} onClick={() => choose({ kind: 'type', id: type.id })}>
              {type.name}<span>{type.itemCount}</span>
            </button>
          ))}
          <p className="spaces-nav__group">Campos personalizados</p>
          {fields.length === 0 ? <p className="spaces-muted spaces-nav__empty">Nenhum campo cadastrado.</p> : fields.map((field) => (
            <button key={field.id} type="button" aria-current={isOn('field', field.id) ? 'true' : undefined} onClick={() => choose({ kind: 'field', id: field.id })}>
              {field.name}<span>{plural(field.itemTypeIds.length, 'tipo', 'tipos')}</span>
            </button>
          ))}
        </nav>
        <div className="spaces-main">
          {form}
          <section className="spaces-summary" aria-label="Resumo da seleção"><Kpis cards={kpis} /></section>
          <div className="spaces-pair">{detail}<Timeline versions={configuration.versions} /></div>
          {configuration.workflows.map((workflow) => (
            <TransitionFlow key={workflow.id} base={base} workflow={workflow} disabled={disabled} run={run} />
          ))}
          {distribution}
          {typeEntry ? <TypeMovements base={base} canManage={canManage} /> : null}
        </div>
      </div>
    </div>
  );
}

/**
 * Saídas permitidas entre etapas consecutivas (REI-662, pergunta 9). Cada seta liga ou desliga uma
 * saída; a tabela completa é enviada ao servidor, que recusa a combinação se alguma etapa ficar sem caminho.
 */
function TransitionFlow({ base, workflow, disabled, run }: {
  base: string; workflow: Configuration['workflows'][number]; disabled: boolean; run: (action: () => Promise<unknown>) => Promise<boolean>;
}) {
  const sequence = [...workflow.stages].sort((left, right) => left.position - right.position);
  const allowed = (from: string, to: string) => workflow.transitions.some((item) => item.fromStageId === from && item.toStageId === to);

  function toggle(from: string, to: string) {
    const current = workflow.transitions.map((item) => ({ fromStageId: item.fromStageId, toStageId: item.toStageId }));
    const next = allowed(from, to)
      ? current.filter((item) => !(item.fromStageId === from && item.toStageId === to))
      : [...current, { fromStageId: from, toStageId: to }];
    void run(() => lawSend('PUT', `${base}/workflows/${encodeURIComponent(workflow.id)}/transitions`, { transitions: next }));
  }

  return (
    <section className="spaces-card tr-flow" aria-label={`Transições entre etapas: ${workflow.name}`}>
      <header className="spaces-card__head">
        <div><h2>Transições entre etapas</h2><p>Fluxo de {workflow.name}, com as saídas permitidas. Cumprida não tem saída.</p></div>
      </header>
      <div className="tr-flow__track">
        {sequence.map((stage, index) => {
          const next = sequence[index + 1];
          const finalStage = stage.terminal;
          return (
            <span key={stage.id} className="tr-flow__step">
              <span className={`tr-flow__node${finalStage ? ' is-final' : ''}`}><b>{stage.name}</b></span>
              {next ? (
                <button type="button" className={`tr-flow__arrow${allowed(stage.id, next.id) ? ' is-on' : ''}`}
                  disabled={disabled || finalStage}
                  aria-label={`${allowed(stage.id, next.id) ? 'Bloquear' : 'Permitir'} saída de ${stage.name} para ${next.name}`}
                  aria-pressed={allowed(stage.id, next.id)}
                  onClick={() => toggle(stage.id, next.id)}><StreamIcon name="Keyboard-Arrow-Right--Streamline-Ultimate.png" /></button>
              ) : null}
            </span>
          );
        })}
      </div>
      <p className="spaces-muted tr-flow__note">Saídas fora do fluxo ficam bloqueadas. Para liberar ou bloquear uma saída, clique na seta entre duas etapas.</p>
    </section>
  );
}

function StageDetail({ stage, total, disabled, onRename }: { stage: Stage; total: number; disabled: boolean; onRename: (name: string) => Promise<boolean> }) {
  const [name, setName] = useState(stage.name);
  const save = (event?: FormEvent) => { event?.preventDefault(); if (name.trim() && name.trim() !== stage.name) void onRename(name.trim()); };
  return (
    <section className="spaces-card" style={stagger(2)} aria-label={`Etapa ${stage.name}`}>
      <header className="spaces-card__head"><div><p className="spaces-kicker">Etapa selecionada</p><h2 className="spaces-stage-title">{stage.name}</h2></div></header>
      <form className="spaces-rule" onSubmit={save}>
        <span>Nome</span>
        <input className="spaces-inline" aria-label={`Novo nome de ${stage.name}`} value={name} maxLength={120} disabled={disabled}
          onChange={(event) => setName(event.target.value)} onBlur={() => save()} />
      </form>
      <div className="spaces-rule"><span>Código</span><code>{stage.code}</code></div>
      <div className="spaces-rule"><span>Posição no fluxo</span><code>{stage.position} de {total}</code></div>
      <div className="spaces-rule"><span>Categoria</span><span className="spaces-badge">{categoryNames[stage.category] ?? stage.category}</span></div>
      <div className="spaces-rule"><span>Itens na etapa</span><code>{stage.itemCount}</code></div>
    </section>
  );
}

function submitForm(event: FormEvent<HTMLFormElement>, run: (values: FormData) => void | Promise<void>) {
  event.preventDefault();
  run(new FormData(event.currentTarget));
}
