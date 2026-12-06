'use client';

import Button from '@atlaskit/button/default/button';
import type { LawHierarchyRule, LawHierarchyRuleChange, LawWorkSpaceSummary } from '@fokus/contracts';
import { EmptyState, PageShell } from '@fokus/ui';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';
import { WorkspaceSelect } from '../tasks/task-workspace';
import { useLawSession } from '../session-context';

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
    <PageShell className="tasks">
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

function RuleList({ data, onChanged }: { data: Data; onChanged: () => void }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  function edit(rule: LawHierarchyRule) {
    setProblem(null);
    setDraft({
      rule,
      minChildren: String(rule.minChildren),
      maxChildren: rule.maxChildren === null ? '' : String(rule.maxChildren),
    });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    const limits = parseLimits(draft);
    if (typeof limits === 'string') {
      setProblem(limits);
      return;
    }
    setSaving(true);
    setProblem(null);
    try {
      await lawSend('PATCH', `/workspaces/${encodeURIComponent(data.space.id)}/hierarchy-rules/${encodeURIComponent(draft.rule.id)}`, limits);
      setDraft(null);
      onChanged();
    } catch (error) {
      setProblem(messageFor(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="tasks-panel">
      {draft && (
        <form className="hierarchy-form" onSubmit={save} aria-label={`Editar limites de ${draft.rule.parentTypeName} para ${draft.rule.childTypeName}`}>
          <label>Mínimo de {draft.rule.childTypeName.toLowerCase()}
            <input type="number" min={0} max={999} step={1} required value={draft.minChildren}
              onChange={(event) => setDraft({ ...draft, minChildren: event.target.value })} />
          </label>
          <label>Máximo de {draft.rule.childTypeName.toLowerCase()}
            <input type="number" min={1} max={999} step={1} placeholder="Sem limite" value={draft.maxChildren}
              onChange={(event) => setDraft({ ...draft, maxChildren: event.target.value })} />
          </label>
          <Button type="submit" appearance="primary" isDisabled={saving}>Salvar limites</Button>
          <Button appearance="subtle" onClick={() => { setDraft(null); setProblem(null); }} isDisabled={saving}>Cancelar</Button>
          <p className="hierarchy-note">Reduzir os limites só é aceito quando todos os {draft.rule.parentTypeName.toLowerCase()} existentes continuam dentro da regra.</p>
        </form>
      )}
      {problem && <p className="tasks-alert" role="alert">{problem}</p>}
      {data.rules.length === 0 ? <EmptyState title="Nenhuma regra de hierarquia"><p>Este espaço ainda não tem tipos relacionados.</p></EmptyState> : (
        <div className="task-table-scroll">
          <table className="task-table task-table--comfortable" aria-label="Regras de hierarquia de tipos">
            <thead><tr><th scope="col">Tipo pai</th><th scope="col">Pode conter</th><th scope="col">Mínimo</th><th scope="col">Máximo</th><th scope="col">Ações</th></tr></thead>
            <tbody>
              {data.rules.map((rule) => {
                const label = `${rule.parentTypeName} contém ${rule.childTypeName}`;
                return (
                  <tr key={rule.id}>
                    <td>{rule.parentTypeName}</td>
                    <td>{rule.childTypeName}</td>
                    <td>{rule.minChildren}</td>
                    <td>{rule.maxChildren === null ? 'Sem limite' : rule.maxChildren}</td>
                    <td>
                      <button type="button" className="task-chip" aria-label={`Editar limites: ${label}`} disabled={saving} onClick={() => edit(rule)}>Editar</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
