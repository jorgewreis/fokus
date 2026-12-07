'use client';

import type { AssignmentCandidate } from '../tasks/assignment-candidate';

import Button from '@atlaskit/button/default/button';
import type {
  LawAllocationCriterion,
  LawAllocationRoleCode,
  LawAllocationRule,
  LawAllocationRuleChange,
  LawAllocationRuleChangeAction,
  LawAllocationRuleInput,
  LawAllocationRuleList,
  LawUnitMember,
  LawWorkSpaceSummary,
} from '@fokus/contracts';
import { EmptyState, PageShell } from '@fokus/ui';
import { Fragment, useCallback, useEffect, useState, type FormEvent } from 'react';
import { LawApiError, lawGet, lawSend, roleNames } from '../../lib/law-api';
import { useLawSession } from '../session-context';
import { personName } from '../tasks/format';

type Data = { space: LawWorkSpaceSummary; list: LawAllocationRuleList; members: LawUnitMember[]; candidates: AssignmentCandidate[] };

type Draft = { ruleId: string | null; taskTypeId: string; criterion: LawAllocationCriterion; target: string };

const emptyDraft: Draft = { ruleId: null, taskTypeId: '', criterion: 'user', target: '' };

const actionNames: Record<LawAllocationRuleChangeAction, string> = {
  created: 'Criada', updated: 'Alterada', activated: 'Ativada', deactivated: 'Desativada',
};

const failureMessages: Record<string, string> = {
  permission_denied: 'Seu perfil não permite alterar regras.',
  invalid_allocation_rule: 'A regra aponta para uma pessoa, função ou tipo que não está disponível.',
  allocation_rule_already_active: 'Já existe uma regra ativa para este tipo de tarefa. Edite ou desative a atual.',
  allocation_rule_not_found: 'A regra não existe mais.',
};

const messageFor = (error: unknown): string =>
  (error instanceof LawApiError ? failureMessages[error.code] : undefined) ?? 'Não foi possível concluir. Tente novamente.';

async function load(): Promise<Data | null> {
  const space = (await lawGet<LawWorkSpaceSummary[]>('/workspaces'))[0];
  if (!space) return null;
  const base = `/workspaces/${encodeURIComponent(space.id)}`;
  const [list, members, candidates] = await Promise.all([
    lawGet<LawAllocationRuleList>(`${base}/allocation-rules`),
    lawGet<LawUnitMember[]>(`${base}/members`),
    lawGet<AssignmentCandidate[]>(`${base}/assignment-candidates?purpose=creation_rule`),
  ]);
  return { space, list, members, candidates };
}

export function RulesWorkspace() {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('work.catalog.manage'));
  return (
    <PageShell className="tasks">
      <header className="tasks-heading">
        <h1>Regras de alocação</h1>
        <p>Indicam quem recebe uma tarefa criada sem responsável. A chefia confirma cada indicação.</p>
      </header>
      {allowed ? <Rules /> : (
        <section className="route-state fs-card" role="status">
          <h2>Sem permissão para ver as regras</h2>
          <p>Somente a chefia e o administrador consultam e alteram as regras de alocação.</p>
        </section>
      )}
    </PageShell>
  );
}

function Rules() {
  const [data, setData] = useState<Data | null | undefined>(undefined);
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
        <h2>Não foi possível carregar as regras</h2>
        <Button onClick={reload}>Tentar novamente</Button>
      </section>
    );
  }
  if (data === undefined) return <section className="route-state fs-card" role="status"><h2>Carregando regras…</h2></section>;
  if (data === null) return <EmptyState title="Nenhum espaço de trabalho ativo"><p>A unidade ainda não tem um espaço de Gestão de Expedições ativo.</p></EmptyState>;
  return <RuleList data={data} onChanged={reload} />;
}

function RuleList({ data, onChanged }: { data: Data; onChanged: () => void }) {
  const base = `/workspaces/${encodeURIComponent(data.space.id)}/allocation-rules`;
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [history, setHistory] = useState<{ ruleId: string; changes: LawAllocationRuleChange[] } | null>(null);

  const nameOf = (subject: string | null) => {
    const matches = data.members.filter((item) => item.subject === subject);
    return matches.length === 1 ? personName(matches[0]) : 'Pessoa não identificada';
  };
  const targetOf = (criterion: LawAllocationCriterion, subject: string | null, role: LawAllocationRoleCode | null) =>
    criterion === 'role' ? `Função: ${role ? roleNames[role] : ''}` : `Pessoa: ${nameOf(subject)}`;

  async function send(action: () => Promise<unknown>) {
    setSaving(true);
    setProblem(null);
    try {
      await action();
      setDraft(emptyDraft);
      setHistory(null);
      onChanged();
    } catch (error) {
      setProblem(messageFor(error));
    } finally {
      setSaving(false);
    }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    const input: LawAllocationRuleInput = {
      taskTypeId: draft.taskTypeId,
      criterion: draft.criterion,
      ...(draft.criterion === 'user' ? { assigneeSubject: draft.target } : { role: draft.target as LawAllocationRoleCode }),
    };
    void send(() => draft.ruleId
      ? lawSend('PUT', `${base}/${encodeURIComponent(draft.ruleId)}`, input)
      : lawSend('POST', base, input));
  }

  function edit(rule: LawAllocationRule) {
    setProblem(null);
    setDraft({ ruleId: rule.id, taskTypeId: rule.taskType.id, criterion: rule.criterion, target: rule.criterion === 'user' ? '' : rule.role ?? '' });
  }

  async function toggleHistory(ruleId: string) {
    if (history?.ruleId === ruleId) { setHistory(null); return; }
    try {
      setHistory({ ruleId, changes: await lawGet<LawAllocationRuleChange[]>(`${base}/${encodeURIComponent(ruleId)}/history`) });
    } catch (error) {
      setProblem(messageFor(error));
    }
  }

  return (
    <div className="tasks-panel">
      <form className="rules-form" onSubmit={save} aria-label={draft.ruleId ? 'Editar regra' : 'Nova regra'}>
        <label>Tipo de tarefa
          <select required value={draft.taskTypeId} onChange={(event) => setDraft({ ...draft, taskTypeId: event.target.value })}>
            <option value="">Escolher…</option>
            {data.list.taskTypes.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}
          </select>
        </label>
        <label>Critério
          <select value={draft.criterion} onChange={(event) => setDraft({ ...draft, criterion: event.target.value as LawAllocationCriterion, target: '' })}>
            <option value="user">Pessoa específica</option>
            <option value="role">Função</option>
          </select>
        </label>
        <label>{draft.criterion === 'user' ? 'Pessoa' : 'Função'}
          <select required value={draft.target} onChange={(event) => setDraft({ ...draft, target: event.target.value })}>
            <option value="">Escolher…</option>
            {draft.criterion === 'user'
              ? data.candidates.map((member) => <option key={member.subject} value={member.subject}>{personName(member)}</option>)
              : (['lead', 'server'] as const).map((role) => <option key={role} value={role}>{roleNames[role]}</option>)}
          </select>
        </label>
        <Button type="submit" appearance="primary" isDisabled={saving}>{draft.ruleId ? 'Salvar alteração' : 'Criar regra'}</Button>
        {draft.ruleId && <Button appearance="subtle" onClick={() => setDraft(emptyDraft)} isDisabled={saving}>Cancelar</Button>}
      </form>
      {draft.ruleId && draft.criterion === 'user' && <p className="tasks-report">Selecione novamente a pessoa para confirmar a identidade da regra.</p>}
      {draft.criterion === 'role' && <p className="tasks-report">Com várias pessoas na função, é indicada a que tem menos tarefas abertas.</p>}
      {problem && <p className="tasks-alert" role="alert">{problem}</p>}
      {data.list.rules.length === 0 ? <EmptyState title="Nenhuma regra"><p>Sem regra, a tarefa precisa nascer com um responsável.</p></EmptyState> : (
        <div className="task-table-scroll">
          <table className="task-table task-table--comfortable" aria-label="Regras de alocação">
            <thead><tr><th scope="col">Tipo de tarefa</th><th scope="col">Indica</th><th scope="col">Situação</th><th scope="col">Ações</th></tr></thead>
            <tbody>
              {data.list.rules.map((rule) => {
                const label = `regra de ${rule.taskType.name}, ${rule.criterion === 'user' ? `Pessoa: ${rule.assignee ? personName(rule.assignee) : 'Pessoa não identificada'}` : targetOf(rule.criterion, null, rule.role)}`;
                return (
                  <Fragment key={rule.id}>
                    <tr>
                      <td>{rule.taskType.name}</td>
                      <td>{rule.criterion === 'user' ? `Pessoa: ${rule.assignee ? personName(rule.assignee) : 'Pessoa não identificada'}` : targetOf(rule.criterion, null, rule.role)}</td>
                      <td>{rule.active ? 'Ativa' : 'Desativada'}</td>
                      <td>
                        <span className="rules-actions">
                          <button type="button" className="task-chip" aria-label={`Editar ${label}`} disabled={saving} onClick={() => edit(rule)}>Editar</button>
                          <button type="button" className="task-chip" aria-label={`${rule.active ? 'Desativar' : 'Ativar'} ${label}`} disabled={saving}
                            onClick={() => void send(() => lawSend('PUT', `${base}/${encodeURIComponent(rule.id)}/status`, { active: !rule.active }))}>
                            {rule.active ? 'Desativar' : 'Ativar'}
                          </button>
                          <button type="button" className="task-chip" aria-label={`Histórico da ${label}`} aria-expanded={history?.ruleId === rule.id}
                            onClick={() => void toggleHistory(rule.id)}>Histórico</button>
                        </span>
                      </td>
                    </tr>
                    {history?.ruleId === rule.id && (
                      <tr className="rules-history">
                        <td colSpan={4}>
                          <ul>
                            {history.changes.map((change) => (
                              <li key={`${change.occurredAt}-${change.action}`}>
                                {new Date(change.occurredAt).toLocaleString('pt-BR', { timeZone: 'America/Bahia' })} · {actionNames[change.action]} por {personName(change.actor)} · {targetOf(change.rule.criterion, change.rule.assigneeSubject, change.rule.role)}
                              </li>
                            ))}
                          </ul>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
