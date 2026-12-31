'use client';

import { Button, LoadingState } from '@fokus/ui';
import { lawShortName, LAW_TASK_DEADLINE_RULE_LABELS, LAW_TASK_DEADLINE_RULES, type LawTaskDeadlineRule, type LawTaskModel, type LawUnitMember, type LawWorkSpaceSummary } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { LawApiError, lawSend } from '../../lib/law-api';
import { lawQuery, spaceMembersQuery, useWorkspaces } from '../../lib/law-query';
import { PRIORITIES, PRIORITY_NAMES, describeRule, draftFromVersion, emptyDraft, inputFromDraft, performerOf, validateModelDraft, type ModelDraft } from './task-model-form';
import { DefenseTermField } from './defense-term-field';
import { PerformerField } from './performer-field';
import { ControlListField } from './control-list-field';
import { NumberTypeField } from './number-type-field';
import { formatCourtDate } from '../../lib/dates';

type Data = { space: LawWorkSpaceSummary; models: LawTaskModel[]; members: LawUnitMember[] };

const statusNames: Record<LawTaskModel['status'], string> = { active: 'Ativo', archived: 'Arquivado', pending_review: 'Revisar migração' };
const failures: Record<string, string> = {
  permission_denied: 'Seu perfil não permite alterar modelos de tarefa.',
  invalid_task_model: 'Há dados inválidos no modelo. Revise prazo, pontos e quem faz.',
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
          <p>Nome, prazo, pontos e quem faz são definidos aqui e valem para todas as expedições que usam a tarefa.</p>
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
  const memberName = (subject: string) => lawShortName(members.find((member) => member.subject === subject)?.displayName) || subject;
  const set = (patch: Partial<ModelDraft>) => setDraft((current) => ({ ...current, ...patch }));
  const oldRules = version && !performerOf(version) ? version.rules : [];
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
        <label>Nome do modelo<input value={draft.name} onChange={(event) => set({ name: event.target.value })} maxLength={160} /></label>
        <label>Pontuação (1 a 5)
          <select value={draft.points} onChange={(event) => set({ points: event.target.value })}>
            {[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <label>Prazo em dias<input inputMode="numeric" value={draft.maximumDays} onChange={(event) => set({ maximumDays: event.target.value })} /></label>
        <label>Contagem do prazo
          <select value={draft.deadlineRule ?? 'CPP_798'} onChange={(event) => set({ deadlineRule: event.target.value as LawTaskDeadlineRule })}>
            {LAW_TASK_DEADLINE_RULES.map((rule) => <option key={rule} value={rule}>{LAW_TASK_DEADLINE_RULE_LABELS[rule]}</option>)}
          </select>
        </label>
      </div>
      <DefenseTermField value={Boolean(draft.defenseTerm)} onChange={(defenseTerm) => set({ defenseTerm })} />
      {model && !performerOf(version ?? { rules: [] }) && <p className="task-models__notice">
        {oldRules.length ? `Este modelo ainda distribui pelas regras antigas: ${oldRules.map((rule) => describeRule(rule, memberName)).join('; ')}.` : 'Este modelo ainda não diz quem faz a tarefa.'} Escolha o setor ou a pessoa e publique.</p>}
      <PerformerField spaceId={spaceId} name="task-model" value={draft.performer} isSignature={draft.isSignature} onChange={(performer) => set({ performer })} onSignature={(isSignature) => set({ isSignature })} />
      <NumberTypeField spaceId={spaceId} value={draft.numberTypeId} onChange={(numberTypeId) => set({ numberTypeId })} />
      <ControlListField value={draft.controlListId} onChange={(controlListId) => set({ controlListId })} />
      <fieldset className="task-models__loose">
        <legend>Só quando a tarefa for avulsa</legend>
        <div className="task-models__grid">
          <label>Prioridade mínima
            <select value={draft.minimumPriority} onChange={(event) => set({ minimumPriority: event.target.value as ModelDraft['minimumPriority'] })}>
              {PRIORITIES.map((value) => <option key={value} value={value}>{PRIORITY_NAMES[value]}</option>)}
            </select>
          </label>
          <label>Sobe um nível a cada quantos dias vencida<input inputMode="numeric" value={draft.overdueDaysPerLevel} onChange={(event) => set({ overdueDaysPerLevel: event.target.value })} /></label>
        </div>
        <p className="panel-note">Dentro de uma expedição, a prioridade é a da expedição.</p>
      </fieldset>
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
