'use client';

import { Button, EmptyState, Icon, LoadingState, PageShell, StateCard, useConfirm } from '@fokus/ui';
import { LAW_COMPETENCES, LAW_TEMPLATE_STAGES, lawSuggestionCovered, lawTemplateSuggestions, type LawExpeditionTemplate, type LawExpeditionTemplateDraft, type LawTaskModel, type LawTemplateSuggestion } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { Fragment, useCallback, useState } from 'react';
import { lawSend } from '../../lib/law-api';
import { invalidateLaw, lawQuery, useWorkspaces } from '../../lib/law-query';
import { activeCompetences, useUnitCompetences } from '../../lib/unit-competences';
import { FloatingMenu } from '../floating-menu';
import { useLawSession } from '../session-context';
import { useActs } from '../tasks/act-catalog';
import { plural } from '../tasks/format';
import { TaskModelsPanel } from './task-models-panel';
import { TemplateBuilder } from './template-builder';
import { TemplateDetail } from './template-detail';
import { draftsPath, messageFor, statusNames, templatesPath } from './template-messages';
import { stepsOf, type DraftTask } from './template-versions';
import './templates-workspace.css';
import './template-builder.css';

type Tab = 'expeditions' | 'tasks';
type Open = { kind: 'list' } | { kind: 'build'; template: LawExpeditionTemplate | null; draft: LawExpeditionTemplateDraft | null; suggestion?: LawTemplateSuggestion }
  | { kind: 'detail'; templateId: string; asking: 'archive' | 'delete' | null };

export function TemplatesWorkspace() {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('work.catalog.manage'));
  if (allowed) return <PageShell className="tasks templates"><Models /></PageShell>;
  return (
    <PageShell className="tasks templates">
      <header className="tasks-heading"><h1>Modelos</h1></header>
      <StateCard title="Sem permissão para ver os modelos">
        <p>Somente a chefia e o administrador criam e alteram modelos de expedição.</p>
      </StateCard>
    </PageShell>
  );
}

function Models() {
  const spaces = useWorkspaces();
  const spaceId = spaces.data?.[0]?.id ?? '';
  // Sempre do servidor ao abrir; a resposta atualiza o cache que a nova expedição lê.
  const templatesQuery = useQuery({ ...lawQuery<LawExpeditionTemplate[]>(templatesPath(spaceId)), enabled: Boolean(spaceId), staleTime: 0 });
  const draftsQuery = useQuery({ ...lawQuery<LawExpeditionTemplateDraft[]>(draftsPath(spaceId)), enabled: Boolean(spaceId), staleTime: 0 });
  const taskModels = useQuery({ ...lawQuery<LawTaskModel[]>(`/workspaces/${encodeURIComponent(spaceId)}/task-models`), enabled: Boolean(spaceId) }).data;
  const [tab, setTab] = useState<Tab>('expeditions');
  const [open, setOpen] = useState<Open>({ kind: 'list' });
  const [notice, setNotice] = useState('');
  const { refetch: refetchSpaces } = spaces;
  const { refetch: refetchTemplates } = templatesQuery;
  const { refetch: refetchDrafts } = draftsQuery;
  const reload = useCallback(() => { void refetchSpaces(); if (spaceId) { void refetchTemplates(); void refetchDrafts(); } }, [refetchSpaces, refetchTemplates, refetchDrafts, spaceId]);
  const templates = templatesQuery.data;
  const drafts = draftsQuery.data;

  if (open.kind === 'build') {
    return <TemplateBuilder spaceId={spaceId} base={open.template} draft={open.draft} suggestion={open.suggestion ?? null} taskModels={taskModels ?? null}
      onClose={(message) => { setNotice(message ?? ''); setOpen({ kind: 'list' }); reload(); }} />;
  }
  const shown = open.kind === 'detail' ? templates?.find((template) => template.id === open.templateId) : undefined;
  const draftOf = (templateId: string) => drafts?.find((draft) => draft.templateId === templateId) ?? null;
  const edit = (template: LawExpeditionTemplate) => { setNotice(''); setOpen({ kind: 'build', template, draft: draftOf(template.id) }); };
  if (shown && open.kind === 'detail') {
    return <TemplateDetail key={shown.id} spaceId={spaceId} template={shown} asking={open.asking} onBack={() => setOpen({ kind: 'list' })} onEdit={() => edit(shown)}
      onChanged={reload} onRemoved={() => { setOpen({ kind: 'list' }); reload(); }} />;
  }
  const failed = (spaces.isError && !spaces.data) || [templatesQuery, draftsQuery].some((query) => query.isError && !query.data);
  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'expeditions', label: 'Expedições', count: templates && drafts ? templates.length + drafts.filter((draft) => !draft.templateId).length : undefined },
    { id: 'tasks', label: 'Tarefas', count: taskModels?.filter((model) => model.status !== 'archived').length },
  ];
  return (
    <>
      <header className="tasks-heading templates-heading">
        <div>
          <h1>Modelos</h1>
          <p>Cada expedição é uma sequência de tarefas. Ao concluir uma, a próxima é liberada.</p>
        </div>
        {tab === 'expeditions' && templates && <Button action="create" onClick={() => { setNotice(''); setOpen({ kind: 'build', template: null, draft: null }); }}>Novo modelo</Button>}
      </header>
      <div className="templates-tabs" role="tablist" aria-label="Cadastros de modelos">
        {tabs.map((item) => (
          <button key={item.id} type="button" role="tab" id={`templates-tab-${item.id}`} aria-selected={tab === item.id}
            aria-controls="templates-tabpanel" onClick={() => setTab(item.id)}>{item.label}{item.count === undefined ? '' : ` ${item.count}`}</button>
        ))}
      </div>
      <div id="templates-tabpanel" role="tabpanel" aria-labelledby={`templates-tab-${tab}`}>
        {tab === 'tasks' ? <TaskModelsPanel /> : failed ? (
          <StateCard tone="alert" title="Não foi possível carregar os modelos"><Button action="retry" onClick={reload}>Tentar novamente</Button></StateCard>
        ) : spaces.data?.length === 0 ? (
          <EmptyState illustration="workspace" title="Nenhum espaço de trabalho ativo"><p>A unidade ainda não tem um espaço de Gestão de Expedições ativo.</p></EmptyState>
        ) : !templates || !drafts ? <LoadingState variant="cards" label="Carregando modelos…" /> : (
          <TemplateCards spaceId={spaceId} templates={templates} drafts={drafts} taskModels={taskModels ?? []} notice={notice} onEdit={edit}
            onSuggestion={(suggestion) => { setNotice(''); setOpen({ kind: 'build', template: null, draft: null, suggestion }); }}
            onOpenDraft={(draft) => setOpen({ kind: 'build', template: null, draft })} onDetail={(templateId, asking) => { setNotice(''); setOpen({ kind: 'detail', templateId, asking }); }}
            onDiscarded={(message) => { setNotice(message); void invalidateLaw(draftsPath(spaceId)); }} />
        )}
      </div>
    </>
  );
}

/** Até esta quantidade, as etapas já aparecem abertas. */
const OPEN_SUGGESTIONS = 8;

function TemplateCards({ spaceId, templates, drafts, taskModels, notice, onEdit, onSuggestion, onOpenDraft, onDetail, onDiscarded }: {
  spaceId: string; templates: readonly LawExpeditionTemplate[]; drafts: readonly LawExpeditionTemplateDraft[]; taskModels: readonly LawTaskModel[]; notice: string;
  onEdit: (template: LawExpeditionTemplate) => void; onSuggestion: (suggestion: LawTemplateSuggestion) => void; onOpenDraft: (draft: LawExpeditionTemplateDraft) => void;
  onDetail: (templateId: string, asking: 'archive' | 'delete' | null) => void; onDiscarded: (message: string) => void;
}) {
  const confirm = useConfirm();
  const acts = useActs().data?.acts ?? [];
  const competences = useUnitCompetences(Boolean(useLawSession().authorization?.permissions.includes('process.read')));
  const [problem, setProblem] = useState('');
  const pointsOf = (task: Pick<DraftTask, 'title' | 'taskModelId'>) => {
    const model = taskModels.find((item) => (task.taskModelId ? item.id === task.taskModelId : item.name === task.title));
    return model?.versions.find((version) => version.number === model.currentVersion)?.points ?? 0;
  };
  const summary = (tasks: readonly DraftTask[], suggested: readonly string[]) => [
    suggested.length ? `Sugerido em ${suggested.join(', ')}` : 'Nenhum ato sugere este modelo',
    plural(tasks.length, 'tarefa', 'tarefas'), plural(tasks.reduce((sum, task) => sum + pointsOf(task), 0), 'ponto', 'pontos')];
  async function discard(draft: LawExpeditionTemplateDraft) {
    const name = draft.content.name || 'sem nome';
    if (!await confirm({ title: `Descartar o rascunho ${name}?`, message: 'O que foi montado nele se perde.', confirmLabel: 'Descartar', tone: 'danger' })) return;
    setProblem('');
    try { await lawSend('DELETE', `${draftsPath(spaceId)}/${encodeURIComponent(draft.id)}`); onDiscarded('Rascunho descartado.'); } catch (error) { setProblem(messageFor(error)); }
  }
  const news = drafts.filter((draft) => !draft.templateId);
  // A sugestão some quando vira rascunho ou modelo da unidade, ainda que arquivado depois, e quando a unidade já tinha o mesmo modelo antes dela.
  // Sem saber as competências, nada é sugerido.
  const used = new Set([...drafts.map((draft) => draft.content.suggestion), ...templates.map((template) => template.suggestion)]);
  const suggestions = lawTemplateSuggestions(activeCompetences(competences) ?? []).filter((item) => !used.has(item.key) && !lawSuggestionCovered(item, templates.map((template) => template.name)));
  const ordered = [...templates].sort((one, other) => Number(one.status === 'archived') - Number(other.status === 'archived'));
  return (
    <>
      {notice && <p className="templates-notice" role="status">{notice}</p>}
      {problem && <p className="tasks-alert" role="alert">{problem}</p>}
      {templates.length + news.length === 0 && <EmptyState title="Nenhum modelo cadastrado"><p>Crie um modelo para publicar expedições a partir dele.</p></EmptyState>}
      <ul className="template-cards" aria-label="Modelos de expedição">
        {news.map((draft) => (
          <li key={draft.id} className="template-card">
            <div className="template-card__top">
              <h2>{draft.content.name || 'Modelo sem nome'}</h2>
              <span className="template-tag template-tag--draft">Rascunho</span>
              <CardMenu name={draft.content.name || 'Modelo sem nome'}>
                {(close) => <>
                  <Button action="edit" onClick={() => { close(); onOpenDraft(draft); }}>Continuar</Button>
                  <Button action="delete" onClick={() => { close(); void discard(draft); }}>Descartar</Button>
                </>}
              </CardMenu>
            </div>
            <p className="template-card__summary">{plural(draft.content.tasks.length, 'tarefa', 'tarefas')}, ainda não pode ser usado</p>
            <Chain tasks={draft.content.tasks} />
          </li>
        ))}
        {ordered.map((template) => {
          const tasks = template.versions.find((version) => version.number === template.currentVersion)?.tasks ?? [];
          const active = template.status === 'active';
          const draft = drafts.find((item) => item.templateId === template.id);
          return (
            <li key={template.id} className="template-card" data-archived={!active || undefined}>
              <div className="template-card__top">
                <h2>{template.name}</h2>
                {draft && <span className="template-tag template-tag--draft">Rascunho da versão {template.currentVersion + 1}</span>}
                <span className={`template-tag${active ? ' template-tag--live' : ''}`}>{statusNames[template.status]}</span>
                <CardMenu name={template.name}>
                  {(close) => <>
                    {active && <Button action="edit" onClick={() => { close(); onEdit(template); }}>{draft ? 'Continuar rascunho' : 'Editar'}</Button>}
                    <Button action="open" onClick={() => { close(); onDetail(template.id, null); }}>Versões</Button>
                    {active && <Button action="interrupt" onClick={() => { close(); onDetail(template.id, 'archive'); }}>Arquivar</Button>}
                    <Button action="delete" onClick={() => { close(); onDetail(template.id, 'delete'); }}>Excluir</Button>
                  </>}
                </CardMenu>
              </div>
              <p className="template-card__summary">{active ? summary(tasks, acts.filter((act) => act.templateId === template.id).map((act) => act.act)).join(' · ') : 'Fora da criação de expedições'}</p>
              <Chain tasks={tasks} />
            </li>
          );
        })}
      </ul>
      {suggestions.length > 0 && (
        <section className="template-suggestions" aria-labelledby="template-suggestions-title">
          <h2 id="template-suggestions-title">Sugeridos pelas competências da unidade</h2>
          <p>São pontos de partida, na ordem do rito. Cada um só vale depois de conferido e publicado.</p>
          {Object.entries(LAW_TEMPLATE_STAGES).map(([stage, title]) => ({ stage, title, items: suggestions.filter((item) => item.stage === stage) })).filter(({ items }) => items.length > 0).map(({ stage, title, items }) => (
            <details key={stage} className="template-stage" open={suggestions.length <= OPEN_SUGGESTIONS}>
              <summary><h3>{title}</h3><span className="template-tag">{plural(items.length, 'sugestão', 'sugestões')}</span></summary>
              <ul className="template-cards" aria-label={`Modelos sugeridos: ${title}`}>
                {items.map((item) => (
                  <li key={item.key} className="template-card">
                    <div className="template-card__top">
                      <h4>{item.name}</h4>
                      <Button action="open" small aria-label={`Conferir ${item.name}`} onClick={() => onSuggestion(item)}>Conferir</Button>
                    </div>
                    <p className="template-card__summary">{LAW_COMPETENCES.filter((entry) => item.competences.includes(entry.code)).map((entry) => entry.label).join(', ')} · {plural(item.tasks.length, 'tarefa', 'tarefas')}</p>
                    <Chain tasks={item.tasks} />
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </section>
      )}
    </>
  );
}

function CardMenu({ name, children }: { name: string; children: (close: () => void) => React.ReactNode }) {
  return (
    <FloatingMenu label={`Ações de ${name}`} triggerClassName="template-card__more" triggerContent={<Icon name="ellipsis" />} menuClassName="template-card__menu"
      menuRole="dialog" menuWidth={210} panelLabel={`Ações de ${name}`}>
      {({ close }) => children(close)}
    </FloatingMenu>
  );
}

/** As tarefas na ordem, com as simultâneas na mesma moldura. */
function Chain({ tasks }: { tasks: readonly Pick<DraftTask, 'title' | 'startsWithPrevious' | 'entry'>[] }) {
  return (
    <ol className="template-chain">
      {stepsOf(tasks).map((group, index) => (
        <Fragment key={group.step}>
          {index > 0 && <li aria-hidden="true" className="template-chain__arrow"><Icon name="arrow-right" /></li>}
          <li className={group.tasks.length > 1 ? 'template-chain__together' : undefined}>
            {group.tasks.map(({ task, index: position }) => <span key={position} data-entry={task.entry ?? 'always'}>{task.title || 'Tarefa a escolher'}</span>)}
          </li>
        </Fragment>
      ))}
    </ol>
  );
}
