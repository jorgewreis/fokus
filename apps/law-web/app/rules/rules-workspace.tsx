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
import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { LawApiError, lawGet, lawSend, roleNames } from '../../lib/law-api';
import { useLawSession } from '../session-context';
import { personName, plural } from '../tasks/format';
import { Count, percent, stagger } from '../analytics/charts';
import { StreamIcon } from '../stream-icon';

type Data = { space: LawWorkSpaceSummary; list: LawAllocationRuleList; members: LawUnitMember[]; candidates: AssignmentCandidate[] };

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
    <PageShell className="tasks rules">
      <header className="tasks-heading">
        <h1>Regras de alocação</h1>
        <p>
          Indicam quem recebe uma tarefa criada sem responsável. A chefia confirma cada indicação.
          {' '}
          <Link href="/distribution-preview">Protótipo da distribuição ponderada</Link>
          {' '}
          (modo operacional indisponível; dados fictícios).
        </p>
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

type Row = { id: string; name: string; rule: LawAllocationRule | null };

function RuleList({ data, onChanged }: { data: Data; onChanged: () => void }) {
  const base = `/workspaces/${encodeURIComponent(data.space.id)}/allocation-rules`;
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);

  const rows: Row[] = data.list.taskTypes.map((type) => {
    const mine = data.list.rules.filter((rule) => rule.taskType.id === type.id);
    const rule = mine.find((item) => item.active) ?? [...mine].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null;
    return { id: type.id, name: type.name, rule };
  });
  const selected = rows.find((row) => row.id === picked) ?? rows[0] ?? null;
  const active = rows.filter((row) => row.rule?.active).length;
  const uncovered = rows.length - active;

  const nameOf = (subject: string | null) => {
    const matches = data.members.filter((item) => item.subject === subject);
    return matches.length === 1 ? personName(matches[0]) : 'Pessoa não identificada';
  };
  const targetOf = (criterion: LawAllocationCriterion, subject: string | null, role: LawAllocationRoleCode | null) =>
    criterion === 'role' ? `Função: ${role ? roleNames[role] : ''}` : `Pessoa: ${nameOf(subject)}`;
  const indicates = (rule: LawAllocationRule) =>
    rule.criterion === 'user' ? `Pessoa: ${rule.assignee ? personName(rule.assignee) : 'Pessoa não identificada'}` : targetOf(rule.criterion, null, rule.role);

  async function send(action: () => Promise<unknown>): Promise<boolean> {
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

  if (rows.length === 0) return <EmptyState title="Nenhum tipo de tarefa"><p>Cadastre tipos de tarefa em Espaços e etapas para definir regras de alocação.</p></EmptyState>;

  return (
    <div className="rules-layout">
      <p className="analytics__insight" style={stagger(0)}>
        {uncovered > 0
          ? `${plural(uncovered, 'tipo de tarefa não tem', 'tipos de tarefa não têm')} regra ativa de ${rows.length}: nesses, a tarefa precisa nascer com um responsável.`
          : 'Todos os tipos de tarefa têm regra ativa: nenhuma tarefa nasce sem indicação de responsável.'}
      </p>
      {problem ? <p className="tasks-alert" role="alert">{problem}</p> : null}
      <div className="rules-split">
        <nav className="rules-nav" aria-label="Tipos de tarefa">
          <p className="rules-nav__group">Tipos de tarefa</p>
          {rows.map((row) => (
            <button key={row.id} type="button" aria-current={selected?.id === row.id ? 'true' : undefined} onClick={() => { setPicked(row.id); setProblem(null); }}>
              {row.name}
              <span>{row.rule ? (row.rule.active ? (row.rule.criterion === 'role' ? (row.rule.role ? roleNames[row.rule.role] : '') : (row.rule.assignee ? personName(row.rule.assignee) : '—')) : 'desativada') : 'sem regra'}</span>
            </button>
          ))}
        </nav>
        {selected ? (
          <RuleEditor key={`${selected.id}:${selected.rule?.id ?? 'new'}:${selected.rule?.updatedAt ?? ''}`}
            row={selected} data={data} base={base} saving={saving} indicates={indicates} targetOf={targetOf}
            counts={{ active, total: rows.length }} send={send} />
        ) : null}
      </div>
    </div>
  );
}

function RuleEditor({ row, data, base, saving, indicates, targetOf, counts, send }: {
  row: Row; data: Data; base: string; saving: boolean; counts: { active: number; total: number };
  indicates: (rule: LawAllocationRule) => string;
  targetOf: (criterion: LawAllocationCriterion, subject: string | null, role: LawAllocationRoleCode | null) => string;
  send: (action: () => Promise<unknown>) => Promise<boolean>;
}) {
  const rule = row.rule;
  const [criterion, setCriterion] = useState<LawAllocationCriterion>(rule?.criterion ?? 'user');
  const [target, setTarget] = useState(rule?.criterion === 'role' ? rule.role ?? '' : '');
  const [changes, setChanges] = useState<LawAllocationRuleChange[] | null>(null);
  const [historyFailed, setHistoryFailed] = useState(false);
  const ruleId = rule?.id;

  useEffect(() => {
    if (!ruleId) return;
    let live = true;
    lawGet<LawAllocationRuleChange[]>(`${base}/${encodeURIComponent(ruleId)}/history`)
      .then((result) => { if (live) setChanges(result); }, () => { if (live) setHistoryFailed(true); });
    return () => { live = false; };
  }, [base, ruleId]);

  // The same order the API applies: fewest open tasks first, then by identifier.
  const roleMembers = criterion === 'role' && target
    ? data.candidates.filter((member) => member.role === target)
      .sort((left, right) => (left.openTasks ?? 0) - (right.openTasks ?? 0) || (left.subject < right.subject ? -1 : left.subject > right.subject ? 1 : 0))
    : [];
  const peak = Math.max(1, ...roleMembers.map((member) => member.openTasks ?? 0));
  const chosen = criterion === 'user' && target ? data.candidates.find((member) => member.subject === target) : undefined;

  function save(event: FormEvent) {
    event.preventDefault();
    const input: LawAllocationRuleInput = {
      taskTypeId: row.id,
      criterion,
      ...(criterion === 'user' ? { assigneeSubject: target } : { role: target as LawAllocationRoleCode }),
    };
    void send(() => rule ? lawSend('PUT', `${base}/${encodeURIComponent(rule.id)}`, input) : lawSend('POST', base, input));
  }

  return (
    <div className="rules-main">
      <details className="rules-indicators" open style={stagger(0)}>
        <summary>Indicadores</summary>
        <section className="rules-kpis" aria-label="Resumo das regras">
          <article className="rules-kpi" style={stagger(0)}><h2>Regras ativas</h2><p className="rules-kpi__num"><Count value={counts.active} /><span className="rules-kpi__unit">de {counts.total}</span></p><p className="rules-kpi__hint">{percent(counts.active, counts.total)}% dos tipos de tarefa</p></article>
          <article className="rules-kpi" style={stagger(1)}><h2>Situação desta regra</h2><p className="rules-kpi__num rules-kpi__num--text">{rule ? (rule.active ? 'Ativa' : 'Desativada') : 'Sem regra'}</p><p className="rules-kpi__hint">{rule ? `alterada em ${new Date(rule.updatedAt).toLocaleDateString('pt-BR', { timeZone: 'America/Bahia' })}` : 'a tarefa nasce sem indicação'}</p></article>
          <article className="rules-kpi" style={stagger(2)}><h2>Indica</h2><p className="rules-kpi__num rules-kpi__num--text">{rule ? (rule.criterion === 'role' ? 'Função' : 'Pessoa') : '—'}</p><p className="rules-kpi__hint">{rule ? indicates(rule) : 'defina a regra abaixo'}</p></article>
        </section>
      </details>
      <section className="rules-card" style={stagger(3)} aria-label={`Regra de ${row.name}`}>
        <header className="rules-card__head">
          <div><h2>Regra de “{row.name}”</h2><p>{rule ? `Atualizada em ${new Date(rule.updatedAt).toLocaleString('pt-BR', { timeZone: 'America/Bahia' })}` : 'Ainda não há regra para este tipo'}</p></div>
          {rule ? (
            <RuleMenu label={`Ações da regra de ${row.name}`} items={[{ label: rule.active ? 'Desativar regra' : 'Ativar regra', disabled: saving,
              onSelect: () => { void send(() => lawSend('PUT', `${base}/${encodeURIComponent(rule.id)}/status`, { active: !rule.active })); } }]} />
          ) : null}
        </header>
        <form className="rules-sentence" onSubmit={save} aria-label={rule ? 'Editar regra' : 'Nova regra'}>
          <span>Quando uma tarefa do tipo</span><b>{row.name}</b><span>for criada, indicar</span>
          <select aria-label="Critério" value={criterion} onChange={(event) => { setCriterion(event.target.value as LawAllocationCriterion); setTarget(''); }}>
            <option value="user">uma pessoa específica</option>
            <option value="role">uma função</option>
          </select>
          <span>:</span>
          <select required aria-label={criterion === 'user' ? 'Pessoa' : 'Função'} value={target} onChange={(event) => setTarget(event.target.value)}>
            <option value="">Escolher…</option>
            {criterion === 'user'
              ? data.candidates.map((member) => <option key={member.subject} value={member.subject}>{personName(member)}</option>)
              : (['lead', 'server'] as const).map((item) => <option key={item} value={item}>{roleNames[item]}</option>)}
          </select>
          {criterion === 'role' ? <span>, a pessoa com menos tarefas abertas.</span> : <span>.</span>}
          <Button type="submit" appearance="primary" isDisabled={saving || !target}>{rule ? 'Salvar alteração' : 'Criar regra'}</Button>
        </form>
        {rule && criterion === 'user' ? <p className="rules-note">Selecione novamente a pessoa para confirmar a identidade da regra.</p> : null}
        {criterion === 'role' ? <p className="rules-note">Com várias pessoas na função, é indicada a que tem menos tarefas abertas.</p> : null}
      </section>
      <div className="rules-pair">
        <section className="rules-card" style={stagger(4)} aria-label="Quem seria considerado">
          <header className="rules-card__head"><div><h2>Quem seria considerado</h2><p>{criterion === 'role' ? 'Pessoas da função, por tarefas abertas' : 'Pessoa escolhida'}</p></div></header>
          {criterion === 'role' && target ? (
            roleMembers.length === 0 ? <p className="rules-note">Nenhuma pessoa com esta função na unidade.</p> : (
              <ul className="rules-people">{roleMembers.map((member, index) => (
                <li key={member.subject} className={index === 0 ? 'is-picked' : undefined}>
                  <i>{initials(personName(member))}</i><span className="rules-people__name">{personName(member)}</span>
                  {member.openTasks === undefined ? null : (
                    <>
                      <span className="rules-people__track" role="img" aria-label={`${plural(member.openTasks, 'tarefa aberta', 'tarefas abertas')}`}><u style={{ width: `${percent(member.openTasks, peak)}%` }} /></span>
                      <span className="rules-people__count">{member.openTasks}{index === 0 ? ' · indicada' : ''}</span>
                    </>
                  )}
                </li>
              ))}</ul>
            )
          ) : chosen ? (
            <ul className="rules-people"><li><i>{initials(personName(chosen))}</i><span className="rules-people__name">{personName(chosen)}</span>{chosen.openTasks === undefined ? null : <span className="rules-people__count">{plural(chosen.openTasks, 'tarefa aberta', 'tarefas abertas')}</span>}</li></ul>
          ) : <p className="rules-note">Escolha {criterion === 'role' ? 'uma função' : 'uma pessoa'} na frase acima para ver quem seria considerado.</p>}
        </section>
        <section className="rules-card" style={stagger(5)} aria-label="Histórico da regra">
          <header className="rules-card__head"><div><h2>Histórico da regra</h2><p>Quem mudou o quê</p></div></header>
          {!rule ? <p className="rules-note">O histórico aparece depois que a regra for criada.</p> : historyFailed ? <p className="rules-note" role="alert">Não foi possível carregar o histórico desta regra.</p> : changes === null ? <p className="rules-note" role="status">Carregando o histórico…</p> : (
            <ol className="rules-timeline">
              {changes.map((change, index) => (
                <li key={`${change.occurredAt}-${change.action}`} className={index === 0 ? 'is-current' : undefined}>
                  <b>{actionNames[change.action]}</b> por {personName(change.actor)} · {targetOf(change.rule.criterion, change.rule.assigneeSubject, change.rule.role)}
                  <small>{new Date(change.occurredAt).toLocaleString('pt-BR', { timeZone: 'America/Bahia' })}</small>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('');

function RuleMenu({ label, items }: { label: string; items: Array<{ label: string; onSelect: () => void; disabled?: boolean }> }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rules-menu" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
      onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false); }}>
      <button type="button" className="rules-dots" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)}><StreamIcon name="Navigation-Menu-Horizontal--Streamline-Ultimate.png" /></button>
      {open ? (
        <div className="rules-menu__list" role="menu" aria-label={label}>
          {items.map((item) => (
            <button key={item.label} type="button" role="menuitem" disabled={item.disabled} onClick={() => { setOpen(false); item.onSelect(); }}>{item.label}</button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
