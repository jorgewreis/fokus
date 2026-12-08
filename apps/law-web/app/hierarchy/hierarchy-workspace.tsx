'use client';

import Button from '@atlaskit/button/default/button';
import type { LawHierarchyRule, LawHierarchyRuleChange, LawWorkSpaceSummary } from '@fokus/contracts';
import { EmptyState, PageShell } from '@fokus/ui';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';
import { WorkspaceSelect } from '../tasks/task-workspace';
import { useLawSession } from '../session-context';
import { Count, percent, stagger } from '../analytics/charts';
import { plural } from '../tasks/format';

type Data = { spaces: LawWorkSpaceSummary[]; rules: LawHierarchyRule[]; space: LawWorkSpaceSummary };

type Draft = { rule: LawHierarchyRule; minChildren: string; maxChildren: string };

const failureMessages: Record<string, string> = {
  permission_denied: 'Seu perfil não permite alterar a hierarquia de tipos.',
  invalid_hierarchy_rule: 'Os limites não são válidos. Confira os valores e tente novamente.',
  hierarchy_rule_breaks_existing_items: 'Há itens existentes que ficariam fora dos novos limites. Ajuste esses itens antes de apertar a regra.',
  hierarchy_rule_not_found: 'A regra não existe mais. Recarregue a tela.',
};

const messageFor = (error: unknown): string =>
  (error instanceof LawApiError ? failureMessages[error.code] : undefined) ?? 'Não foi possível concluir. Tente novamente.';

/** Valida os campos do formulário e devolve os limites, ou a mensagem do primeiro problema encontrado. */
function parseLimits(draft: Draft): LawHierarchyRuleChange | string {
  if (!/^\d+$/.test(draft.minChildren) || Number(draft.minChildren) > 999) {
    return 'O mínimo deve ser um número inteiro de 0 a 999.';
  }
  const minChildren = Number(draft.minChildren);
  if (draft.maxChildren.trim() === '') return { minChildren, maxChildren: null };
  if (!/^\d+$/.test(draft.maxChildren) || Number(draft.maxChildren) < 1 || Number(draft.maxChildren) > 999) {
    return 'O máximo deve ser um número inteiro de 1 a 999, ou ficar vazio para não ter limite.';
  }
  const maxChildren = Number(draft.maxChildren);
  if (minChildren > maxChildren) return 'O mínimo não pode ser maior que o máximo.';
  return { minChildren, maxChildren };
}

async function loadSpaces(): Promise<LawWorkSpaceSummary[]> {
  return lawGet<LawWorkSpaceSummary[]>('/workspaces');
}

async function loadRules(space: LawWorkSpaceSummary): Promise<LawHierarchyRule[]> {
  return lawGet<LawHierarchyRule[]>(`/workspaces/${encodeURIComponent(space.id)}/hierarchy-rules`);
}

export function HierarchyWorkspace() {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('work.catalog.manage'));
  return (
    <PageShell className="tasks hierarchy">
      <header className="tasks-heading">
        <h1>Hierarquia de tipos</h1>
        <p>Define quais tipos de item podem conter subitens e em que quantidade. O arranjo de expedição e tarefas vem predefinido.</p>
      </header>
      {allowed ? <Hierarchy /> : (
        <section className="route-state fs-card" role="status">
          <h2>Sem permissão para ver a hierarquia</h2>
          <p>Somente a chefia e o administrador consultam e alteram a hierarquia de tipos.</p>
        </section>
      )}
    </PageShell>
  );
}

function Hierarchy() {
  const [spaces, setSpaces] = useState<LawWorkSpaceSummary[] | null | undefined>(undefined);
  const [chosen, setChosen] = useState('');
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((current) => current + 1), []);

  useEffect(() => {
    let active = true;
    loadSpaces().then(
      (result) => { if (active) { setSpaces(result); setFailed(false); } },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [version]);

  if (failed) {
    return (
      <section className="route-state fs-card" role="alert">
        <h2>Não foi possível carregar a hierarquia</h2>
        <Button onClick={reload}>Tentar novamente</Button>
      </section>
    );
  }
  if (spaces === undefined) return <section className="route-state fs-card" role="status"><h2>Carregando hierarquia…</h2></section>;
  const space = spaces?.find((item) => item.id === chosen) ?? spaces?.[0];
  if (!spaces?.length || !space) return <EmptyState title="Nenhum espaço de trabalho ativo"><p>A unidade ainda não tem um espaço de Gestão de Expedições ativo.</p></EmptyState>;
  return (
    <>
      {spaces.length > 1 && <WorkspaceSelect spaces={spaces} value={space.id} onChange={setChosen} />}
      <SpaceRules key={space.id} space={space} spaces={spaces} />
    </>
  );
}

/** Lê e altera as regras de um espaço. Cada espaço tem a própria hierarquia (REI-541). */
function SpaceRules({ space, spaces }: { space: LawWorkSpaceSummary; spaces: LawWorkSpaceSummary[] }) {
  const [rules, setRules] = useState<LawHierarchyRule[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((current) => current + 1), []);

  useEffect(() => {
    let active = true;
    loadRules(space).then(
      (result) => { if (active) { setRules(result); setFailed(false); } },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [space, version]);

  if (failed) {
    return (
      <section className="route-state fs-card" role="alert">
        <h2>Não foi possível carregar a hierarquia</h2>
        <Button onClick={reload}>Tentar novamente</Button>
      </section>
    );
  }
  if (rules === null) return <section className="route-state fs-card" role="status"><h2>Carregando hierarquia…</h2></section>;
  return <RuleList data={{ spaces, space, rules }} onChanged={reload} />;
}

const open = (rule: LawHierarchyRule) => rule.maxChildren === null;
const itemsOf = (count: number, rule: LawHierarchyRule) => `${count} ${count === 1 ? 'item' : 'itens'} do tipo ${rule.childTypeName}`;
const rangeLabel = (rule: LawHierarchyRule) => `${rule.minChildren} a ${rule.maxChildren ?? '∞'}`;

/** Frase de leitura: o que a hierarquia exige hoje, calculado das regras do espaço. */
function insight(rules: LawHierarchyRule[]): string {
  const parts: string[] = [];
  for (const rule of rules) {
    if (rule.minChildren > 0) parts.push(`${rule.parentTypeName} exige no mínimo ${itemsOf(rule.minChildren, rule)}`);
    if (rule.maxChildren !== null) parts.push(`${rule.parentTypeName} aceita no máximo ${itemsOf(rule.maxChildren, rule)}`);
  }
  if (parts.length === 0) return 'Nenhuma regra impõe mínimo ou máximo: todos os tipos aceitam qualquer quantidade de subitens.';
  return `${parts.join('; ')}. Reduzir limites só é aceito se os itens existentes continuarem dentro da regra.`;
}

function RuleList({ data, onChanged }: { data: Data; onChanged: () => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const rules = data.rules;
  const selected = rules.find((rule) => rule.id === picked) ?? rules[0];
  const withMax = rules.filter((rule) => rule.maxChildren !== null);
  const withMin = rules.filter((rule) => rule.minChildren > 0);
  const types = new Set(rules.flatMap((rule) => [rule.parentTypeCode, rule.childTypeCode]));
  const kpis = [
    { title: 'Regras de hierarquia', value: rules.length, unit: rules.length === 1 ? 'regra' : 'regras', hint: `entre ${plural(types.size, 'tipo', 'tipos')} de item` },
    { title: 'Com limite máximo', value: withMax.length, unit: `de ${rules.length}`, hint: withMax[0] ? `${withMax[0].parentTypeName} aceita no máximo ${itemsOf(withMax[0].maxChildren ?? 0, withMax[0])}` : 'nenhuma regra limita a quantidade' },
    { title: 'Com mínimo obrigatório', value: withMin.length, unit: `de ${rules.length}`, hint: withMin[0] ? `${withMin[0].parentTypeName} exige no mínimo ${itemsOf(withMin[0].minChildren, withMin[0])}` : 'nenhuma regra exige subitens' },
  ];
  if (rules.length === 0 || !selected) {
    return <EmptyState title="Nenhuma regra de hierarquia"><p>Este espaço ainda não tem tipos relacionados.</p></EmptyState>;
  }
  return (
    <div className="hierarchy-layout">
      <div className="hierarchy-kpis">
        {kpis.map((card, index) => (
          <article key={card.title} className="hierarchy-kpi" style={stagger(index)}>
            <h2>{card.title}</h2>
            <p className="hierarchy-kpi__num"><Count value={card.value} /><span className="hierarchy-kpi__unit">{card.unit}</span></p>
            <p className="hierarchy-kpi__hint">{card.hint}</p>
          </article>
        ))}
      </div>
      <div className="hierarchy-split">
        <section className="hierarchy-card" style={stagger(3)} aria-label="Mapa da hierarquia">
          <header className="hierarchy-card__head"><div><h2>Mapa da hierarquia</h2><p>Clique em uma ligação para editar os limites</p></div></header>
          <ul className="hierarchy-map">
            {rules.map((rule) => (
              <li key={rule.id}>
                <button type="button" className="hierarchy-link" aria-current={rule.id === selected.id ? 'true' : undefined}
                  aria-label={`Editar limites: ${rule.parentTypeName} contém ${rule.childTypeName}`} onClick={() => setPicked(rule.id)}>
                  <span className="hierarchy-node"><b>{rule.parentTypeName}</b><i>{rule.parentTypeCode}</i></span>
                  <span className="hierarchy-arrow"><em>contém</em><u /><strong className={open(rule) ? 'is-open' : ''}>{rangeLabel(rule)}</strong></span>
                  <span className="hierarchy-node"><b>{rule.childTypeName}</b><i>{rule.childTypeCode}</i></span>
                </button>
              </li>
            ))}
          </ul>
          <p className="analytics__insight hierarchy-insight">{insight(rules)}</p>
        </section>
        <LimitsEditor key={`${selected.id}:${selected.minChildren}:${selected.maxChildren}`} space={data.space} rule={selected} onChanged={onChanged} />
      </div>
    </div>
  );
}

/** Limites da ligação selecionada; o formulário nasce dos valores atuais e o `key` o refaz depois de salvar. */
function LimitsEditor({ space, rule, onChanged }: { space: LawWorkSpaceSummary; rule: LawHierarchyRule; onChanged: () => void }) {
  const [draft, setDraft] = useState<Draft>({ rule, minChildren: String(rule.minChildren), maxChildren: rule.maxChildren === null ? '' : String(rule.maxChildren) });
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const child = rule.childTypeName.toLowerCase();
  const parsed = parseLimits(draft);
  const limits = typeof parsed === 'string' ? null : parsed;
  const min = limits?.minChildren ?? 0;
  const cap = Math.max(10, limits?.maxChildren ?? min);
  const left = limits ? percent(min, cap) : 0;
  const width = limits ? percent((limits.maxChildren ?? cap) - min, cap) : 0;
  const dirty = draft.minChildren !== String(rule.minChildren) || draft.maxChildren !== (rule.maxChildren === null ? '' : String(rule.maxChildren));

  const step = (field: 'minChildren' | 'maxChildren', delta: number) => {
    const raw = draft[field];
    const floor = field === 'minChildren' ? 0 : 1;
    // Sem máximo, o primeiro clique define um limite igual ao mínimo; depois o passo é de uma unidade.
    const next = raw === '' ? Math.max(floor, Number(draft.minChildren) || 0) : Math.min(999, Math.max(floor, Number(raw) + delta));
    setDraft({ ...draft, [field]: String(next) });
  };

  async function save(event: FormEvent) {
    event.preventDefault();
    if (typeof parsed === 'string') { setProblem(parsed); return; }
    setSaving(true);
    setProblem(null);
    try {
      await lawSend('PATCH', `/workspaces/${encodeURIComponent(space.id)}/hierarchy-rules/${encodeURIComponent(rule.id)}`, parsed);
      onChanged();
    } catch (error) {
      setProblem(messageFor(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="hierarchy-card hierarchy-editor" style={stagger(4)} aria-label={`${rule.parentTypeName} contém ${rule.childTypeName}`}>
      <header className="hierarchy-card__head"><div><h2>{rule.parentTypeName} contém {rule.childTypeName}</h2><p>Limites da ligação selecionada</p></div></header>
      <form onSubmit={save} aria-label={`Editar limites de ${rule.parentTypeName} para ${rule.childTypeName}`}>
        <div className="hierarchy-field">
          <div>
            <label htmlFor="hierarchy-min">Mínimo de {child}</label>
            <span className="hierarchy-stepper">
              <button type="button" aria-label={`Diminuir mínimo de ${child}`} disabled={saving} onClick={() => step('minChildren', -1)}>−</button>
              <input id="hierarchy-min" type="number" min={0} max={999} step={1} required value={draft.minChildren} onChange={(event) => setDraft({ ...draft, minChildren: event.target.value })} />
              <button type="button" aria-label={`Aumentar mínimo de ${child}`} disabled={saving} onClick={() => step('minChildren', 1)}>+</button>
            </span>
          </div>
        </div>
        <div className="hierarchy-field">
          <div>
            <label htmlFor="hierarchy-max">Máximo de {child}</label>
            <span className="hierarchy-stepper">
              <button type="button" aria-label={`Diminuir máximo de ${child}`} disabled={saving} onClick={() => step('maxChildren', -1)}>−</button>
              <input id="hierarchy-max" type="number" min={1} max={999} step={1} placeholder="Sem limite" value={draft.maxChildren} onChange={(event) => setDraft({ ...draft, maxChildren: event.target.value })} />
              <button type="button" aria-label={`Aumentar máximo de ${child}`} disabled={saving} onClick={() => step('maxChildren', 1)}>+</button>
            </span>
          </div>
          <button type="button" className="hierarchy-clear" disabled={saving || draft.maxChildren === ''} onClick={() => setDraft({ ...draft, maxChildren: '' })}>Sem limite</button>
        </div>
        <div className="hierarchy-range" aria-hidden="true"><i className={limits?.maxChildren === null ? 'is-open' : ''} style={{ left: `${left}%`, width: `${width}%` }} /></div>
        <p className="hierarchy-range__label">{limits ? `Faixa aceita: ${min} a ${limits.maxChildren ?? 'sem limite'} itens do tipo ${rule.childTypeName}` : 'Confira os valores'}</p>
        {problem && <p className="tasks-alert" role="alert">{problem}</p>}
        <div className="hierarchy-actions">
          <Button type="submit" appearance="primary" isDisabled={saving || !dirty}>Salvar limites</Button>
          <Button appearance="subtle" onClick={() => { setDraft({ rule, minChildren: String(rule.minChildren), maxChildren: rule.maxChildren === null ? '' : String(rule.maxChildren) }); setProblem(null); }} isDisabled={saving || !dirty}>Cancelar</Button>
        </div>
        <p className="hierarchy-note">Reduzir os limites só é aceito quando todos os itens do tipo {rule.parentTypeName} existentes continuam dentro da regra.</p>
      </form>
    </section>
  );
}
