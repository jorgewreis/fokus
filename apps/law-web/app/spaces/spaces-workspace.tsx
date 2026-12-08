'use client';

import { TypeMovements } from './type-movements';
import Button from '@atlaskit/button/default/button';
import { EmptyState, PageShell } from '@fokus/ui';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';
import { useLawSession } from '../session-context';
import { Count, percent, stagger } from '../analytics/charts';
import { plural } from '../tasks/format';

type Stage = { id: string; code: string; name: string; category: string; position: number; terminal: boolean; itemCount: number };
type Configuration = {
  version: number;
  workflows: Array<{ id: string; code: string; name: string; stages: Stage[]; transitions: unknown[] }>;
  itemTypes: Array<{ id: string; code: string; name: string; workflowId: string; requiresAssignee: boolean; requiresDueDate: boolean; status: string; itemCount: number }>;
  customFields: Array<{ id: string; code: string; name: string; fieldType: string; isRequired: boolean; status: string; options: Array<{ code: string; label: string }>; itemTypeIds: string[] }>;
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

function Summary({ configuration }: { configuration: Configuration }) {
  const stages = configuration.workflows.flatMap((workflow) => workflow.stages);
  const activeTypes = configuration.itemTypes.filter((type) => type.status === 'active').length;
  const activeFields = configuration.customFields.filter((field) => field.status === 'active').length;
  const items = stages.reduce((sum, stage) => sum + stage.itemCount, 0);
  const busiest = stages.reduce<Stage | null>((top, stage) => (stage.itemCount > (top?.itemCount ?? 0) ? stage : top), null);
  const cards = [
    { title: 'Versão da configuração', value: configuration.version, unit: 'versão', hint: 'cada alteração cria uma nova' },
    { title: 'Etapas', value: stages.length, unit: stages.length === 1 ? 'etapa' : 'etapas', hint: `em ${plural(configuration.workflows.length, 'fluxo', 'fluxos')}` },
    { title: 'Tipos de item', value: activeTypes, unit: activeTypes === 1 ? 'tipo' : 'tipos', hint: 'ativos no espaço' },
    { title: 'Campos personalizados', value: activeFields, unit: activeFields === 1 ? 'campo' : 'campos', hint: 'ativos no espaço' },
  ];
  return (
    <section className="spaces-summary" aria-label="Resumo da configuração">
      <div className="spaces-summary__kpis">
        {cards.map((card, index) => (
          <article key={card.title} className="spaces-kpi" style={stagger(index)}>
            <h2>{card.title}</h2>
            <p className="spaces-kpi__num"><Count value={card.value} /><span className="spaces-kpi__unit">{card.unit}</span></p>
            <p className="spaces-kpi__hint">{card.hint}</p>
          </article>
        ))}
      </div>
      <p className="analytics__insight" style={stagger(4)}>
        {busiest && items > 0
          ? `A etapa “${busiest.name}” concentra ${percent(busiest.itemCount, items)}% dos ${items} itens do espaço. Itens em andamento não mudam quando a configuração é alterada.`
          : 'Ainda não há itens nas etapas. Alterações de configuração valem apenas para itens criados depois.'}
      </p>
    </section>
  );
}

function Sections({ space, configuration, canManage, onChanged }: {
  space: Space; configuration: Configuration; canManage: boolean; onChanged: () => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function run(action: () => Promise<unknown>) {
    setSaving(true);
    setProblem(null);
    try {
      await action();
      onChanged();
    } catch (error) {
      setProblem(messageFor(error));
    } finally {
      setSaving(false);
    }
  }

  const base = `/workspaces/${encodeURIComponent(space.id)}`;
  const disabled = !canManage || saving;

  return (
    <>
      <Summary configuration={configuration} />
      <section className="fs-card spaces-section" aria-labelledby="space-heading">
        <h2 id="space-heading">{space.name} · versão {configuration.version}</h2>
        {problem ? <p role="alert">{problem}</p> : null}
        {!canManage ? <p className="spaces-muted">Somente leitura: alterar a configuração exige o perfil de chefia ou administrador.</p> : null}
      </section>

      {configuration.workflows.map((workflow) => (
        <section className="fs-card spaces-section" key={workflow.id} aria-labelledby={`stages-${workflow.id}`}>
          <h2 id={`stages-${workflow.id}`}>Etapas · {workflow.name}</h2>
          <table className="spaces-table">
            <thead><tr><th>Ordem</th><th>Nome</th><th>Código</th><th>Tipo</th><th>Itens</th><th>Renomear</th></tr></thead>
            <tbody>
              {workflow.stages.map((stage) => (
                <StageRow key={stage.id} stage={stage} disabled={disabled}
                  onRename={(name) => run(() => lawSend('PATCH', `${base}/stages/${encodeURIComponent(stage.id)}`, { name }))} />
              ))}
            </tbody>
          </table>
          {canManage ? (
            <form className="spaces-form" onSubmit={(event) => submitForm(event, (values) => run(() => lawSend('POST', `${base}/workflows/${encodeURIComponent(workflow.id)}/stages`, {
              code: values.get('code'), name: values.get('name'), category: values.get('category'),
            })))}>
              <label>Código<input name="code" required pattern="[a-z][a-z0-9_]{1,79}" /></label>
              <label>Nome<input name="name" required maxLength={120} /></label>
              <label>Categoria<select name="category" defaultValue="active"><option value="active">Em andamento</option><option value="open">Aberta</option></select></label>
              <Button type="submit" isDisabled={disabled}>Adicionar etapa</Button>
            </form>
          ) : null}
        </section>
      ))}

      <section className="fs-card spaces-section" aria-labelledby="types-heading">
        <h2 id="types-heading">Tipos de item</h2>
        <table className="spaces-table">
          <thead><tr><th>Nome</th><th>Código</th><th>Exige responsável</th><th>Exige prazo</th><th>Itens</th><th>Arquivar</th></tr></thead>
          <tbody>
            {configuration.itemTypes.filter((type) => type.status === 'active').map((type) => (
              <ItemTypeRow key={type.id} type={type} disabled={disabled}
                onSave={(change) => run(() => lawSend('PATCH', `${base}/item-types/${encodeURIComponent(type.id)}`, change))}
                onArchive={() => run(() => lawSend('POST', `${base}/item-types/${encodeURIComponent(type.id)}/archive`))} />
            ))}
          </tbody>
        </table>
        {canManage ? (
          <form className="spaces-form" onSubmit={(event) => submitForm(event, (values) => run(() => lawSend('POST', `${base}/item-types`, {
            code: values.get('code'), name: values.get('name'), workflowId: values.get('workflowId'),
            requiresAssignee: values.get('requiresAssignee') === 'on', requiresDueDate: values.get('requiresDueDate') === 'on',
          })))}>
            <label>Código<input name="code" required pattern="[a-z][a-z0-9_]{1,79}" /></label>
            <label>Nome<input name="name" required maxLength={120} /></label>
            <label>Fluxo<select name="workflowId">{configuration.workflows.map((workflow) => <option key={workflow.id} value={workflow.id}>{workflow.name}</option>)}</select></label>
            <label><span><input type="checkbox" name="requiresAssignee" /> Exige responsável</span></label>
            <label><span><input type="checkbox" name="requiresDueDate" /> Exige prazo</span></label>
            <Button type="submit" isDisabled={disabled}>Criar tipo</Button>
          </form>
        ) : null}
      </section>

      <TypeMovements base={base} canManage={canManage} />

      <section className="fs-card spaces-section" aria-labelledby="fields-heading">
        <h2 id="fields-heading">Campos personalizados</h2>
        <table className="spaces-table">
          <thead><tr><th>Nome</th><th>Código</th><th>Tipo</th><th>Obrigatório</th><th>Opções</th><th>Tipos de item</th><th>Arquivar</th></tr></thead>
          <tbody>
            {configuration.customFields.filter((field) => field.status === 'active').map((field) => (
              <tr key={field.id}>
                <td>{field.name}</td>
                <td><code>{field.code}</code></td>
                <td>{fieldTypeNames[field.fieldType] ?? field.fieldType}</td>
                <td>{field.isRequired ? 'Sim' : 'Não'}</td>
                <td>{field.options.map((option) => option.label).join(', ') || '—'}</td>
                <td>{field.itemTypeIds.length}</td>
                <td>{canManage ? <Button isDisabled={disabled} onClick={() => run(() => lawSend('POST', `${base}/custom-fields/${encodeURIComponent(field.id)}/archive`))}>Arquivar</Button> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {canManage ? (
          <form className="spaces-form" onSubmit={(event) => submitForm(event, (values) => {
            const options = String(values.get('options') ?? '').split('\n').map((line) => line.trim()).filter(Boolean)
              .map((line) => { const [code, ...label] = line.split(':'); return { code: code?.trim(), label: label.join(':').trim() }; });
            const itemTypeIds = values.getAll('itemTypeIds').map(String);
            return run(() => lawSend('POST', `${base}/custom-fields`, {
              code: values.get('code'), name: values.get('name'), fieldType: values.get('fieldType'),
              isRequired: values.get('isRequired') === 'on', options: options.length ? options : undefined, itemTypeIds,
            }));
          })}>
            <label>Código<input name="code" required pattern="[a-z][a-z0-9_]{1,79}" /></label>
            <label>Nome<input name="name" required maxLength={120} /></label>
            <label>Tipo<select name="fieldType">{Object.entries(fieldTypeNames).map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select></label>
            <label>Opções (uma por linha, código:rótulo)<textarea name="options" rows={3} /></label>
            <fieldset><legend className="spaces-muted">Aplica-se a</legend>
              {configuration.itemTypes.filter((type) => type.status === 'active').map((type) => (
                <label key={type.id}><span><input type="checkbox" name="itemTypeIds" value={type.id} /> {type.name}</span></label>
              ))}
            </fieldset>
            <label><span><input type="checkbox" name="isRequired" /> Obrigatório</span></label>
            <Button type="submit" isDisabled={disabled}>Criar campo</Button>
          </form>
        ) : null}
      </section>

      <section className="fs-card spaces-section" aria-labelledby="versions-heading">
        <h2 id="versions-heading">Versões recentes</h2>
        <table className="spaces-table">
          <thead><tr><th>Versão</th><th>Alteração</th><th>Recurso</th><th>Ator</th><th>Data</th></tr></thead>
          <tbody>
            {configuration.versions.map((item) => (
              <tr key={item.number}>
                <td>{item.number}</td><td>{item.action}</td><td>{item.resourceType}</td><td>{item.actorSubject}</td>
                <td>{new Date(item.createdAt).toLocaleString('pt-BR')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}

function StageRow({ stage, disabled, onRename }: { stage: Stage; disabled: boolean; onRename: (name: string) => void }) {
  const [name, setName] = useState(stage.name);
  return (
    <tr>
      <td>{stage.position}</td>
      <td>{stage.name}</td>
      <td><code>{stage.code}</code></td>
      <td><span className="spaces-badge">{categoryNames[stage.category] ?? stage.category}</span></td>
      <td>{stage.itemCount}</td>
      <td>
        <form className="spaces-form" onSubmit={(event: FormEvent) => { event.preventDefault(); if (name.trim() && name !== stage.name) onRename(name.trim()); }}>
          <input aria-label={`Novo nome de ${stage.name}`} value={name} onChange={(event) => setName(event.target.value)} maxLength={120} disabled={disabled} />
          <Button type="submit" isDisabled={disabled || !name.trim() || name === stage.name}>Salvar</Button>
        </form>
      </td>
    </tr>
  );
}

function ItemTypeRow({ type, disabled, onSave, onArchive }: {
  type: Configuration['itemTypes'][number]; disabled: boolean;
  onSave: (change: Record<string, unknown>) => void; onArchive: () => void;
}) {
  return (
    <tr>
      <td>{type.name}</td>
      <td><code>{type.code}</code></td>
      <td><input type="checkbox" aria-label={`Exige responsável: ${type.name}`} checked={type.requiresAssignee} disabled={disabled}
        onChange={(event) => onSave({ requiresAssignee: event.target.checked })} /></td>
      <td><input type="checkbox" aria-label={`Exige prazo: ${type.name}`} checked={type.requiresDueDate} disabled={disabled}
        onChange={(event) => onSave({ requiresDueDate: event.target.checked })} /></td>
      <td>{type.itemCount}</td>
      <td><Button isDisabled={disabled || type.itemCount > 0 || presetTypeCodes.includes(type.code)} onClick={onArchive}>Arquivar</Button></td>
    </tr>
  );
}

function submitForm(event: FormEvent<HTMLFormElement>, run: (values: FormData) => void) {
  event.preventDefault();
  run(new FormData(event.currentTarget));
}
