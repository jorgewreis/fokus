'use client';

import { Button, LoadingState, Icon } from '@fokus/ui';
import { LAW_DEADLINE_RULE_LABELS, LAW_DEADLINE_RULES, type LawDeadlineRule, type LawTaskModel, type LawUnitMember, type LawWorkSpaceSummary } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { LawApiError, lawSend } from '../../lib/law-api';
import { lawQuery, spaceMembersQuery, useWorkspaces } from '../../lib/law-query';
import {
  DONE_KEY, NATURE_NAMES, NATURE_OPTIONS, NOTIFY_NAMES, NOTIFY_OPTIONS, removeStage, stageTargets, stagesTotal, toggleStageTarget, withNature, PRIORITIES, PRIORITY_NAMES, describeRule, emptyStage, draftFromVersion, emptyDraft, emptyRule, inputFromDraft, validateModelDraft,
  type ModelDraft, type RuleDraft, type StageDraft,
} from './task-model-form';
import { NumberTypeField } from './number-type-field';
import { useAbsentToday, withAbsence } from '../tasks/absent-today';
import { formatCourtDate } from '../../lib/dates';

type Data = { space: LawWorkSpaceSummary; models: LawTaskModel[]; members: LawUnitMember[] };

const statusNames: Record<LawTaskModel['status'], string> = { active: 'Ativo', archived: 'Arquivado', pending_review: 'Revisar migração' };
const failures: Record<string, string> = {
  permission_denied: 'Seu perfil não permite alterar modelos de tarefa.',
  invalid_task_model: 'Há dados inválidos no modelo. Revise pontuação, prazo e regras.',
  invalid_assignee: 'O servidor escolhido não pertence a esta unidade.',
  task_model_name_taken: 'Já existe um modelo de tarefa com esse nome.',
  task_model_in_use: 'Este modelo de tarefa está em um modelo de expedição ativo. Retire-o de lá antes de arquivar.',
  document_type_not_found: 'O tipo de documento escolhido não existe mais. Escolha outro.',
  task_model_not_found: 'O modelo não existe mais.',
};
const messageFor = (error: unknown): string =>
  (error instanceof LawApiError ? failures[error.code] : undefined) ?? 'Não foi possível concluir. Tente novamente.';


const currentOf = (model: LawTaskModel) => model.versions.find((version) => version.number === model.currentVersion);
const dateLabel = (iso: string) => formatCourtDate(iso);

export function TaskModelsPanel() {
  const spaces = useWorkspaces();
  const space: LawWorkSpaceSummary | undefined = spaces.data?.[0];
  const base = `/workspaces/${encodeURIComponent(space?.id ?? '')}`;
  // Sempre do servidor ao abrir, como antes; a resposta atualiza o cache da nova expedição e do editor de modelos.
  const modelsQuery = useQuery({ ...lawQuery<LawTaskModel[]>(`${base}/task-models`), enabled: Boolean(space), staleTime: 0 });
  const membersQuery = useQuery({ ...spaceMembersQuery(base), enabled: Boolean(space) });
  const [selectedId, setSelectedId] = useState<string | 'new' | null>(null);
  const { refetch: refetchSpaces } = spaces;
  const { refetch: refetchModels } = modelsQuery;
  const reload = useCallback(() => { void refetchSpaces(); if (space) void refetchModels(); }, [refetchSpaces, refetchModels, space]);
  const failed = [spaces, modelsQuery, membersQuery].some((query) => query.isError && !query.data);
  const data: Data | null | undefined = !spaces.data ? undefined : !space ? null
    : modelsQuery.data && membersQuery.data ? { space, models: modelsQuery.data, members: membersQuery.data } : undefined;

  if (failed) {
    return (
      <section className="task-models fs-card" role="alert">
        <h2>Não foi possível carregar os modelos de tarefa</h2>
        <Button action="retry" onClick={reload}>Tentar novamente</Button>
      </section>
    );
  }
  if (data === undefined) return <LoadingState variant="list" label="Carregando modelos de tarefa…" count={4} />;
  if (data === null) return null;

  const selected = selectedId === 'new' ? null : data.models.find((model) => model.id === selectedId) ?? data.models[0] ?? null;
  const creating = selectedId === 'new' || (data.models.length === 0);

  return (
    <section className="task-models" aria-label="Modelos de tarefa">
      <div className="task-models__head">
        <div>
          <h2>Modelos de tarefa</h2>
          <p>Pontuação, prioridade mínima, prazo máximo e regras de alocação são definidos aqui, nunca na criação da expedição.</p>
        </div>
        <Button action="create" onClick={() => setSelectedId('new')}>Novo modelo de tarefa</Button>
      </div>
      <div className="task-models__layout">
        <nav className="task-models__list" aria-label="Modelos de tarefa cadastrados">
          {data.models.length === 0 && <p className="templates-note">Nenhum modelo de tarefa cadastrado.</p>}
          {data.models.map((model) => (
            <button key={model.id} type="button" className="task-models__item" aria-current={!creating && selected?.id === model.id ? 'true' : undefined}
              onClick={() => setSelectedId(model.id)}>
              <strong>{model.name}</strong>
              <span>{model.status === 'active' ? `Ativo · versão ${model.currentVersion}` : statusNames[model.status]}</span>
            </button>
          ))}
        </nav>
        <ModelForm key={creating ? 'new' : `${selected?.id}-${selected?.currentVersion}`} spaceId={data.space.id}
          model={creating ? null : selected} members={data.members}
          onSaved={(id) => { setSelectedId(id); reload(); }} onGone={() => { setSelectedId(null); reload(); }} />
      </div>
    </section>
  );
}

function ModelForm({ spaceId, model, members, onSaved, onGone }: {
  spaceId: string; model: LawTaskModel | null; members: LawUnitMember[]; onSaved: (id: string) => void; onGone: () => void;
}) {
  const version = model ? currentOf(model) : undefined;
  const [draft, setDraft] = useState<ModelDraft>(() => (model && version ? draftFromVersion(model.name, version) : emptyDraft()));
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const absent = useAbsentToday();
  const memberName = (subject: string) => members.find((member) => member.subject === subject)?.displayName ?? subject;
  const set = (patch: Partial<ModelDraft>) => setDraft((current) => ({ ...current, ...patch }));
  const setRule = (index: number, patch: Partial<RuleDraft>) =>
    set({ rules: draft.rules.map((rule, position) => (position === index ? { ...rule, ...patch } : rule)) });
  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= draft.rules.length) return;
    const rules = [...draft.rules];
    [rules[index], rules[target]] = [rules[target], rules[index]];
    set({ rules });
  };
  const setStage = (index: number, patch: Partial<StageDraft>) =>
    set({ stages: draft.stages.map((stage, position) => (position === index ? { ...stage, ...patch } : stage)) });
  const moveStage = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= draft.stages.length) return;
    const stages = [...draft.stages];
    [stages[index], stages[target]] = [stages[target], stages[index]];
    set({ stages });
  };
  const base = `/workspaces/${encodeURIComponent(spaceId)}/task-models`;

  const save = async () => {
    const invalid = validateModelDraft(draft);
    if (invalid) { setProblem(invalid); return; }
    setSaving(true); setProblem(null);
    try {
      const response = model
        ? await lawSend('PUT', `${base}/${encodeURIComponent(model.id)}`, inputFromDraft(draft))
        : await lawSend('POST', base, inputFromDraft(draft));
      const saved = await response.json() as LawTaskModel;
      onSaved(saved.id);
    } catch (error) { setProblem(messageFor(error)); } finally { setSaving(false); }
  };
  const archive = async () => {
    if (!model) return;
    setSaving(true); setProblem(null);
    try { await lawSend('DELETE', `${base}/${encodeURIComponent(model.id)}`); onGone(); } catch (error) { setProblem(messageFor(error)); } finally { setSaving(false); }
  };
  const nextVersion = model ? model.currentVersion + 1 : 1;

  return (
    <form className="task-models__form law-glass fs-card" noValidate onSubmit={(event) => { event.preventDefault(); void save(); }} aria-label={model ? `Modelo ${model.name}` : 'Novo modelo de tarefa'}>
      <div className="task-models__form-head">
        <div>
          <h3>{model ? model.name : 'Novo modelo de tarefa'}</h3>
          <p>{model && version ? `Versão ${model.currentVersion} publicada em ${dateLabel(version.publishedAt)} · nova versão não altera tarefas abertas` : 'A primeira publicação cria a versão 1.'}</p>
        </div>
        {model && <span className="templates-status">{statusNames[model.status]}</span>}
      </div>
      <div className="task-models__grid">
        <label>Nome do modelo<input value={draft.name} onChange={(event) => set({ name: event.target.value })} maxLength={120} /></label>
        <label>Pontuação (1 a 5)
          <select value={draft.points} onChange={(event) => set({ points: event.target.value })}>
            {[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <label>Prioridade mínima
          <select value={draft.minimumPriority} onChange={(event) => set({ minimumPriority: event.target.value as ModelDraft['minimumPriority'] })}>
            {PRIORITIES.map((value) => <option key={value} value={value}>{PRIORITY_NAMES[value]}</option>)}
          </select>
        </label>
        <label>Prazo máximo de execução
          <span className="task-models__inline"><input inputMode="numeric" value={draft.maximumDays} onChange={(event) => set({ maximumDays: event.target.value })} /><em>{draft.deadlineRule === 'CPC_219' ? 'dias úteis' : 'dias corridos'}</em></span>
        </label>
        <label>Contagem do prazo
          <select value={draft.deadlineRule ?? 'CPP_798'} onChange={(event) => set({ deadlineRule: event.target.value as LawDeadlineRule })}>
            {LAW_DEADLINE_RULES.map((rule) => <option key={rule} value={rule}>{LAW_DEADLINE_RULE_LABELS[rule]}</option>)}
          </select>
        </label>
      </div>
      <NumberTypeField spaceId={spaceId} value={draft.numberTypeId} onChange={(numberTypeId) => set({ numberTypeId })} />
      <p className="task-models__notice">
        Tarefa vencida sobe 1 nível de prioridade a cada{' '}
        <input className="task-models__step" aria-label="Dias vencidos por nível" inputMode="numeric" value={draft.overdueDaysPerLevel}
          onChange={(event) => set({ overdueDaysPerLevel: event.target.value })} /> dias corridos, até Crítica, com aviso ao servidor alocado e registro no histórico.
      </p>
      <div>
        <h4>Regras de alocação (a primeira que servir define o responsável)</h4>
        <ol className="task-models__rules">
          {draft.rules.map((rule, index) => {
            const text = describeRule(rule, memberName);
            return (
              <li key={index} className="task-models__rule">
                <span className="task-models__n">{index + 1}</span>
                <div className="task-models__rule-body">
                  <strong>{text.when}</strong><span>{text.who}</span>
                  <details className="task-models__edit"><summary><Icon name="pencil" /> Editar regra</summary>
                  <div className="task-models__rule-fields">
                    <label>Quem recebe
                      <select value={rule.criterion} onChange={(event) => setRule(index, { criterion: event.target.value as RuleDraft['criterion'] })}>
                        <option value="least_loaded">Menor carga aberta</option><option value="role">Papel</option><option value="user">Servidor específico</option>
                      </select>
                    </label>
                    {rule.criterion === 'user' ? (
                      <label>Servidor
                        <select value={rule.assigneeSubject} onChange={(event) => setRule(index, { assigneeSubject: event.target.value })}>
                          <option value="">Escolha</option>
                          {members.map((member) => <option key={member.subject} value={member.subject}>{withAbsence(member.displayName ?? member.subject, member.subject, absent)}</option>)}
                        </select>
                      </label>
                    ) : (
                      <label>Papel
                        <select value={rule.role} onChange={(event) => setRule(index, { role: event.target.value as 'lead' | 'server' })}>
                          <option value="server">Servidores</option><option value="lead">Chefia</option>
                        </select>
                      </label>
                    )}
                    <label>Classe do ato (vírgula)<input value={rule.actClasses} onChange={(event) => setRule(index, { actClasses: event.target.value })} placeholder="Todas" /></label>
                    <label>Carga aberta até<input inputMode="numeric" value={rule.maxOpenTasks} onChange={(event) => setRule(index, { maxOpenTasks: event.target.value })} placeholder="Sem limite" /></label>
                  </div>
                  <div className="task-models__priorities" role="group" aria-label={`Prioridades da regra ${index + 1}`}>
                    {PRIORITIES.map((priority) => (
                      <label key={priority} className="task-models__check">
                        <input type="checkbox" checked={rule.priorities.includes(priority)}
                          onChange={(event) => setRule(index, { priorities: event.target.checked ? [...rule.priorities, priority] : rule.priorities.filter((entry) => entry !== priority) })} />
                        {PRIORITY_NAMES[priority]}
                      </label>
                    ))}
                  </div>
                  </details>
                </div>
                <span className="task-models__rule-actions">
                  <Button aria-label={`Subir regra ${index + 1}`} isDisabled={index === 0} onClick={() => move(index, -1)}><Icon name="arrow-up" /></Button>
                  <Button aria-label={`Descer regra ${index + 1}`} isDisabled={index === draft.rules.length - 1} onClick={() => move(index, 1)}><Icon name="arrow-down" /></Button>
                  <Button aria-label={`Remover regra ${index + 1}`} isDisabled={draft.rules.length === 1}
                    onClick={() => set({ rules: draft.rules.filter((_, position) => position !== index) })}><Icon name="square-x" /></Button>
                </span>
              </li>
            );
          })}
        </ol>
        <Button action="add" onClick={() => set({ rules: [...draft.rules, emptyRule()] })}>Adicionar regra</Button>
      </div>
      <div className="task-models__stages">
        <h4>Fluxo da tarefa (próprio deste modelo)</h4>
        <p className="task-models__hint">Cada modelo define os seus estados. A natureza diz o que o estado exige: assinatura, envio ou nada de especial. Concluída é sempre o último estado; Cancelada fica sempre disponível.</p>
        {draft.stages.length > 0 && (
          <p className="task-models__path" aria-label="Caminho do fluxo">
            <b>Caminho:</b>
            {draft.stages.map((stage, index) => (
              <span key={stage.key}><span className={`task-models__node task-models__node--${stage.nature}`}>{stage.name || `Estado ${index + 1}`}</span>{' → '}</span>
            ))}
            <span className="task-models__node task-models__node--final">Concluída</span>
          </p>
        )}
        {draft.stages.map((stage, index) => {
          const targets = stageTargets(draft.stages, index);
          const options = [...draft.stages.filter((_, position) => position !== index).map((other) => ({ key: other.key, name: other.name || 'Sem nome' })), { key: DONE_KEY, name: 'Concluída' }];
          return (
            <div key={stage.key} className="task-models__stage">
              <span className="task-models__n">{index + 1}</span>
              <input aria-label={`Nome do estado ${index + 1}`} maxLength={80} value={stage.name} placeholder="Nome do estado"
                onChange={(event) => setStage(index, { name: event.target.value })} />
              <select aria-label={`Natureza do estado ${index + 1}`} value={stage.nature} onChange={(event) => setStage(index, withNature(stage, event.target.value as StageDraft['nature']))}>
                {NATURE_OPTIONS.map((option) => <option key={option} value={option}>{NATURE_NAMES[option]}</option>)}
              </select>
              <span className="task-models__inline">
                <input aria-label={`Tempo máximo do estado ${index + 1}`} inputMode="numeric" required aria-required="true" min={1} max={90} value={stage.maximumDays}
                  onChange={(event) => setStage(index, { maximumDays: event.target.value })} /><em>d</em>
              </span>
              <select aria-label={`Quem é avisado no estado ${index + 1}`} value={stage.notify}
                onChange={(event) => setStage(index, { notify: event.target.value as StageDraft['notify'] })}>
                {NOTIFY_OPTIONS.map((option) => <option key={option} value={option}>{NOTIFY_NAMES[option]}</option>)}
              </select>
              <span className="task-models__rule-actions">
                <Button aria-label={`Subir estado ${index + 1}`} isDisabled={index === 0} onClick={() => moveStage(index, -1)}><Icon name="arrow-up" /></Button>
                <Button aria-label={`Descer estado ${index + 1}`} isDisabled={index === draft.stages.length - 1} onClick={() => moveStage(index, 1)}><Icon name="arrow-down" /></Button>
                <Button aria-label={`Remover estado ${index + 1}`} onClick={() => set({ stages: removeStage(draft.stages, index) })}><Icon name="square-x" /></Button>
              </span>
              <div className="task-models__stage-sub">
                <fieldset className="task-models__targets">
                  <legend>Segue para:</legend>
                  {options.map((option) => (
                    <label key={option.key} className={targets.includes(option.key) ? 'is-on' : ''}>
                      <input type="checkbox" checked={targets.includes(option.key)} onChange={() => set({ stages: toggleStageTarget(draft.stages, index, option.key) })} />
                      {option.name}
                    </label>
                  ))}
                </fieldset>
              </div>
            </div>
          );
        })}
        {draft.stages.length > 0 && (
          <p className={`task-models__hint${stagesTotal(draft.stages) > Number(draft.maximumDays) ? ' task-models__hint--over' : ''}`} role="status">
            Soma dos tempos dos estados: {stagesTotal(draft.stages)} de {Number(draft.maximumDays) || 0} dias do prazo máximo de execução. Cada estado leva de 1 a 90 dias.
          </p>
        )}
        <div className="task-models__stage task-models__stage--final"><span className="task-models__n">{draft.stages.length + 1}</span><span>Concluída (final, fixa) · Cancelada sempre disponível</span></div>
        <div><Button action="add" isDisabled={draft.stages.length >= 20} onClick={() => set({ stages: [...draft.stages, emptyStage()] })}>Adicionar estado</Button></div>
      </div>
      {problem && <p className="route-state" role="alert">{problem}</p>}
      <div className="task-models__footer">
        <span>Alterações valem para tarefas criadas depois da publicação.</span>
        <span className="task-models__buttons">
          {model && <Button action="interrupt" isDisabled={saving} onClick={() => void archive()}>Arquivar modelo</Button>}
          <Button action="confirm" type="submit" isDisabled={saving}>{`Publicar versão ${nextVersion}`}</Button>
        </span>
      </div>
    </form>
  );
}
