'use client';

import { Button, LoadingState, PageShell, StateCard } from '@fokus/ui';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useState, type FormEvent } from 'react';
import type { LawSector, LawSectorHealth, LawSectorInput, LawSectorMoveAct, LawUnitMember } from '@fokus/contracts';
import { LawApiError, lawSend } from '../../../lib/law-api';
import { getLawQueryClient, invalidateLaw, lawQuery, lawQueryKey, spaceMembersQuery, useWorkspaces } from '../../../lib/law-query';
import { useLawSession } from '../../session-context';
import '../../tasks/tasks.css';
import './sectors.css';

const healthLabels: Record<LawSectorHealth, string> = { complete: 'Completo', no_deputy: 'Sem suplente', no_responsible: 'Sem responsável' };
const healthClasses: Record<LawSectorHealth, string> = { complete: 'sectors-tag--ok', no_deputy: 'sectors-tag--mut', no_responsible: 'sectors-tag--warn' };

const failures: Record<string, string> = {
  sector_name_taken: 'Já existe um setor com esse nome.',
  sector_in_use: 'Este setor já aparece em expedições: o nome não pode mudar. Arquive-o e crie outro, se for o caso.',
  sector_is_entry: 'Este é o setor inicial dos processos. Escolha outro em "Movimentação dos processos" antes de arquivar.',
  invalid_person: 'Escolha apenas pessoas ativas da unidade.',
  invalid_sector: 'Confira o nome e as pessoas: responsável e suplente devem ser diferentes.',
  sector_not_found: 'O setor não existe mais. Atualize a página.',
  permission_denied: 'Somente a chefia e o administrador alteram setores.',
};
const failureMessage = (error: unknown): string => {
  if (error instanceof LawApiError && error.code === 'person_in_another_sector') {
    return `Essa pessoa já atua em ${error.detail ?? 'outro setor'}. Cada servidor atua em um só setor, exceto a chefia e o magistrado.`;
  }
  return (error instanceof LawApiError ? failures[error.code] : undefined) ?? 'Não foi possível salvar. Tente novamente.';
};

/** Chefia e magistrado respondem por mais de um setor: só os demais ficam travados em um. */
const answersForSeveral = (member: LawUnitMember): boolean => ['judge', 'lead'].includes(member.role);

/** Setor ativo, diferente do aberto, onde cada servidor já está. */
function placedElsewhere(sectors: readonly LawSector[], members: readonly LawUnitMember[], currentId: string | null): Map<string, string> {
  const exempt = new Set(members.filter(answersForSeveral).map((member) => member.subject));
  const placed = new Map<string, string>();
  for (const sector of sectors) {
    if (sector.status !== 'active' || sector.id === currentId) continue;
    for (const entry of [sector.responsible, sector.deputy, ...sector.queue]) {
      if (entry && !exempt.has(entry.subject) && !placed.has(entry.subject)) placed.set(entry.subject, sector.name);
    }
  }
  return placed;
}

export function SectorsWorkspace() {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('process.catalog.manage'));
  return (
    <PageShell className="tasks sectors">
      <header className="tasks-heading">
        <h1>Setores</h1>
        <p>Cada setor tem responsável, suplente e fila. Toda unidade começa com Cartório e Gabinete e cadastra os que precisar. Um setor nunca é excluído: é arquivado.</p>
      </header>
      {allowed ? <SectorsBoard /> : (
        <StateCard title="Sem permissão para configurar os setores">
          <p>Somente a chefia e o administrador cadastram setores.</p>
        </StateCard>
      )}
    </PageShell>
  );
}

const ACTS_PATH = '/sector-move-acts';
const actFailures: Record<string, string> = {
  sector_not_found: 'O setor escolhido não está mais ativo. Atualize a página.',
  act_is_state: 'Concluso é a situação de quem já está no gabinete. O ato é "Conclusão".',
};
type MoveRules = { acts: LawSectorMoveAct[]; sectors: Array<{ id: string; name: string }>; entrySectorId: string | null };

type Draft = { name: string; headTitle: string; responsible: string; deputy: string; queue: string[] };
const blank: Draft = { name: '', headTitle: '', responsible: '', deputy: '', queue: [] };
const draftOf = (sector: LawSector): Draft => ({
  name: sector.name, headTitle: sector.headTitle ?? '', responsible: sector.responsible?.subject ?? '', deputy: sector.deputy?.subject ?? '', queue: sector.queue.map((member) => member.subject),
});

function SectorsBoard() {
  const spaces = useWorkspaces();
  const spaceId = spaces.data?.[0]?.id ?? '';
  const [selected, setSelected] = useState<string | 'new'>('');
  const base = `/workspaces/${encodeURIComponent(spaceId)}`;
  const sectorsQuery = useQuery({ ...lawQuery<LawSector[]>(`${base}/sectors`), enabled: Boolean(spaceId) });
  const membersQuery = useQuery({ ...spaceMembersQuery(base), enabled: Boolean(spaceId) });
  const failed = sectorsQuery.isError || membersQuery.isError;
  const sectors = sectorsQuery.data && membersQuery.data ? sectorsQuery.data : null;
  const members: LawUnitMember[] = membersQuery.data ?? [];

  // Depois de uma edição, setores e membros vêm do servidor: mover pessoas de setor muda as duas listas.
  const reload = useCallback(() => { void invalidateLaw(`${base}/sectors`); void invalidateLaw(`${base}/members`); void invalidateLaw(ACTS_PATH); void invalidateLaw('/process-sectors'); }, [base]);
  if (failed || (spaces.isError && !spaces.data) || spaces.data?.length === 0) return <p className="panel-error" role="alert">Não foi possível carregar os setores.</p>;
  if (!sectors) return <LoadingState variant="list" label="Carregando os setores…" count={4} />;

  const active = sectors.filter((sector) => sector.status === 'active');
  const archived = sectors.filter((sector) => sector.status === 'archived');
  const unattended = active.filter((sector) => sector.health === 'no_responsible');
  const current = selected === 'new' ? null : sectors.find((sector) => sector.id === selected) ?? active[0] ?? null;
  const creating = selected === 'new';
  return (
    <>
      {unattended.map((sector) => (
        <p key={sector.id} className="sectors-alert" role="alert">
          {sector.name} está sem responsável ativo nem suplente. A chefia é avisada no mesmo dia.
        </p>
      ))}
      <div className="sectors-layout">
        <nav className="sectors-list fs-card" aria-label="Setores cadastrados">
          <div className="sectors-list__head">
            <h2>Setores</h2>
            <Button action="create" onClick={() => setSelected('new')}>Novo setor</Button>
          </div>
          <ul>
            {[...active, ...archived].map((sector) => (
              <li key={sector.id}>
                <button type="button" className={`sectors-item${sector.status === 'archived' ? ' sectors-item--archived' : ''}${sector.health === 'no_responsible' && sector.status === 'active' ? ' sectors-item--bad' : ''}`}
                  aria-current={!creating && current?.id === sector.id ? 'true' : undefined} onClick={() => setSelected(sector.id)}>
                  <span>{sector.name}</span>
                  <small>{sector.headTitle ? `${sector.headTitle} · ` : ''}{sector.status === 'archived' ? 'arquivado' : sector.responsible ? sector.responsible.displayName ?? sector.responsible.subject : 'sem responsável'} · {sector.inUse} em uso</small>
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <SectorEditor key={creating ? 'new' : current?.id ?? 'none'} spaceId={spaceId} sector={creating ? null : current} members={members}
          elsewhere={placedElsewhere(sectors, members, creating ? null : current?.id ?? null)}
          onSaved={(id) => { setSelected(id); reload(); }} onArchived={() => { setSelected(''); reload(); }} />
      </div>
      <MoveActs />
    </>
  );
}

function SectorEditor({ spaceId, sector, members, elsewhere, onSaved, onArchived }: {
  spaceId: string; sector: LawSector | null; members: readonly LawUnitMember[]; elsewhere: ReadonlyMap<string, string>; onSaved: (id: string) => void; onArchived: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(sector ? draftOf(sector) : blank);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [pick, setPick] = useState('');
  const base = `/workspaces/${encodeURIComponent(spaceId)}/sectors`;
  const nameOf = (subject: string) => members.find((member) => member.subject === subject)?.displayName ?? subject;
  const archived = sector?.status === 'archived';
  const body: LawSectorInput = {
    name: draft.name.trim(), headTitle: draft.headTitle.trim() || null, responsibleSubject: draft.responsible || null, deputySubject: draft.deputy || null, queue: draft.queue,
  };
  const valid = Boolean(body.name) && !(body.responsibleSubject && body.responsibleSubject === body.deputySubject);

  const run = async (action: () => Promise<void>) => {
    setSaving(true); setError('');
    try { await action(); } catch (failure) { setError(failureMessage(failure)); } finally { setSaving(false); }
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!valid || archived) return;
    void run(async () => {
      const response = await lawSend(sector ? 'PUT' : 'POST', sector ? `${base}/${encodeURIComponent(sector.id)}` : base, body);
      onSaved((await response.json() as LawSector).id);
    });
  };
  const move = (index: number, by: -1 | 1) => setDraft((state) => {
    const next = [...state.queue];
    const target = index + by;
    if (target < 0 || target >= next.length) return state;
    [next[index], next[target]] = [next[target]!, next[index]!];
    return { ...state, queue: next };
  });
  const available = members.filter((member) => !draft.queue.includes(member.subject));
  // Quem já atua em outro setor não é oferecido de novo, a menos que já esteja neste: a regra vale na API também.
  const optionLabel = (member: LawUnitMember) => `${member.displayName ?? member.subject}${elsewhere.has(member.subject) ? ` · já atua em ${elsewhere.get(member.subject)}` : ''}`;
  const blocked = (member: LawUnitMember, chosen?: string) => elsewhere.has(member.subject) && member.subject !== chosen;
  const conflicts = sector ? [...new Map([sector.responsible, sector.deputy, ...sector.queue]
    .flatMap((entry) => (entry?.alsoIn?.length ? [[entry.subject, entry] as const] : []))).values()] : [];

  return (
    <form className="sectors-main fs-card" onSubmit={save} aria-label={sector ? `Setor ${sector.name}` : 'Novo setor'}>
      <div className="sectors-main__head">
        <h2>{sector ? sector.name : 'Novo setor'}</h2>
        {sector && <span className={`sectors-tag ${archived ? 'sectors-tag--mut' : healthClasses[sector.health]}`}>{archived ? 'Arquivado' : healthLabels[sector.health]}</span>}
      </div>
      <label className="sectors-name">Nome do setor
        <input value={draft.name} maxLength={80} disabled={archived} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
      </label>
      <label className="sectors-name">Cargo do chefe do setor
        <input value={draft.headTitle} maxLength={80} disabled={archived} placeholder="Ex.: Diretor de Secretaria"
          onChange={(event) => setDraft({ ...draft, headTitle: event.target.value })} />
      </label>
      <div className="sectors-fields">
        <label>{draft.headTitle.trim() ? `Chefe do setor (${draft.headTitle.trim()})` : 'Responsável'}
          <select value={draft.responsible} disabled={archived} onChange={(event) => setDraft({ ...draft, responsible: event.target.value })}>
            <option value="">Sem responsável</option>
            {members.map((member) => <option key={member.subject} value={member.subject} disabled={blocked(member, draft.responsible)}>{optionLabel(member)}</option>)}
          </select>
        </label>
        <label>Suplente
          <select value={draft.deputy} disabled={archived} onChange={(event) => setDraft({ ...draft, deputy: event.target.value })}>
            <option value="">Sem suplente</option>
            {members.map((member) => <option key={member.subject} value={member.subject} disabled={blocked(member, draft.deputy)}>{optionLabel(member)}</option>)}
          </select>
        </label>
      </div>
      {conflicts.map((entry) => (
        <p key={entry.subject} className="panel-error" role="status">
          {entry.displayName ?? entry.subject} também atua em {entry.alsoIn?.join(', ')}. Cada servidor atua em um só setor: retire a pessoa de um deles.
        </p>
      ))}
      {body.responsibleSubject && body.responsibleSubject === body.deputySubject && <span className="panel-error">Responsável e suplente devem ser pessoas diferentes.</span>}
      <section aria-label="Fila do setor">
        <h3>Fila do setor</h3>
        <p className="sectors-note">Ordem em que as tarefas do setor são distribuídas.</p>
        {draft.queue.length === 0 ? <p className="sectors-note">A fila está vazia.</p> : (
          <ol className="sectors-queue">
            {draft.queue.map((subject, index) => (
              <li key={subject}>
                <span className="sectors-queue__n">{index + 1}</span>
                <span className="sectors-queue__name">{nameOf(subject)}</span>
                <span className="sectors-queue__role">{subject === draft.responsible ? 'responsável' : subject === draft.deputy ? 'suplente' : 'membro'}</span>
                {!archived && (
                  <>
                    <Button action="step" onClick={() => move(index, -1)} isDisabled={index === 0} aria-label={`Subir ${nameOf(subject)} na fila`}>Subir</Button>
                    <Button action="step" onClick={() => move(index, 1)} isDisabled={index === draft.queue.length - 1} aria-label={`Descer ${nameOf(subject)} na fila`}>Descer</Button>
                    <Button action="delete" onClick={() => setDraft({ ...draft, queue: draft.queue.filter((item) => item !== subject) })} aria-label={`Retirar ${nameOf(subject)} da fila`}>Retirar</Button>
                  </>
                )}
              </li>
            ))}
          </ol>
        )}
        {!archived && available.length > 0 && (
          <div className="sectors-add">
            <select value={pick} aria-label="Pessoa a incluir na fila" onChange={(event) => setPick(event.target.value)}>
              <option value="">Escolha uma pessoa</option>
              {available.map((member) => <option key={member.subject} value={member.subject} disabled={blocked(member)}>{optionLabel(member)}</option>)}
            </select>
            <Button action="add" isDisabled={!pick} onClick={() => { setDraft({ ...draft, queue: [...draft.queue, pick] }); setPick(''); }}>Incluir na fila</Button>
          </div>
        )}
      </section>
      {sector && <p className="sectors-note">{sector.inUse > 0 ? `Usado em ${sector.inUse} ${sector.inUse === 1 ? 'expedição' : 'expedições'}: não pode ser excluído, só arquivado, e o nome não muda.` : 'Setor nunca é excluído, só arquivado.'}</p>}
      {error && <p className="panel-error" role="alert">{error}</p>}
      {!archived && (
        <div className="sectors-actions">
          {sector && <Button action="interrupt" isDisabled={saving} onClick={() => void run(async () => { await lawSend('DELETE', `${base}/${encodeURIComponent(sector.id)}`); onArchived(); })}>Arquivar</Button>}
          <Button action="confirm" type="submit" isDisabled={saving || !valid}>Salvar</Button>
        </div>
      )}
    </form>
  );
}

/** Atos que movem o processo, cada um para o seu setor, e o setor inicial (REI-932). Valem para modelos e para nova consulta ao DataJud. */
function MoveActs() {
  const query = useQuery(lawQuery<MoveRules>(ACTS_PATH));
  const rules = query.data ?? null;
  const [draft, setDraft] = useState({ act: '', sectorId: '' });
  const [message, setMessage] = useState<string | null>(null);
  if (!rules) return query.isError ? <p className="panel-error" role="alert">Não foi possível carregar os atos.</p> : null;
  const { acts, sectors, entrySectorId } = rules;
  const keep = (next: Partial<MoveRules>) => getLawQueryClient().setQueryData(lawQueryKey(ACTS_PATH), { ...rules, ...next });

  async function save(next: LawSectorMoveAct[]): Promise<boolean> {
    setMessage(null);
    try {
      const response = await lawSend('PUT', ACTS_PATH, { acts: next });
      keep(await response.json() as Pick<MoveRules, 'acts'>);
      return true;
    } catch (error) {
      setMessage((error instanceof LawApiError ? actFailures[error.code] : undefined) ?? 'Não foi possível salvar. Confira se o ato já não está na lista.');
      return false;
    }
  }
  const change = (act: string, patch: Partial<LawSectorMoveAct>) => void save(acts.map((item) => (item.act === act ? { ...item, ...patch } : item)));
  async function changeEntry(sectorId: string) {
    setMessage(null);
    try {
      const response = await lawSend('PUT', '/process-sectors/entry', { sectorId });
      keep(await response.json() as Pick<MoveRules, 'sectors' | 'entrySectorId'>);
      void invalidateLaw('/process-sectors');
    } catch { setMessage('Não foi possível trocar o setor inicial. Atualize a página.'); }
  }
  async function add(event: FormEvent) {
    event.preventDefault();
    const act = draft.act.trim();
    if (act && draft.sectorId && await save([...acts, { act, enabled: true, sectorId: draft.sectorId }])) setDraft({ act: '', sectorId: '' });
  }
  const options = sectors.map((sector) => <option key={sector.id} value={sector.id}>{sector.name}</option>);
  const pending = acts.some((item) => item.enabled && !item.sectorId);
  return (
    <section className="tasks-panel sectors-acts" aria-label="Movimentação dos processos">
      <h2>Movimentação dos processos</h2>
      <p className="panel-note">Quando um modelo ou uma nova consulta ao DataJud traz um destes atos, o processo vai para o setor indicado, venha de onde vier.</p>
      <label className="sectors-entry">Setor inicial
        <select value={entrySectorId ?? ''} aria-describedby="sectors-entry-help" onChange={(event) => void changeEntry(event.target.value)}>
          {!entrySectorId && <option value="">Nenhum setor ativo</option>}{options}
        </select>
      </label>
      <p className="panel-note" id="sectors-entry-help">Onde está o processo que nunca foi movido. A troca vale também para os que já estão no Acervo sem movimentação.</p>
      <h3>Atos</h3>
      <ul className="sectors-acts-list">
        {acts.map((item) => (
          <li key={item.act}>
            <label><input type="checkbox" checked={item.enabled} onChange={() => change(item.act, { enabled: !item.enabled })} /> {item.act}</label>
            <select value={item.sectorId ?? ''} aria-label={`Setor de destino de ${item.act}`} aria-invalid={(item.enabled && !item.sectorId) || undefined}
              onChange={(event) => change(item.act, { sectorId: event.target.value })}>
              {!item.sectorId && <option value="" disabled>Escolha o setor</option>}{options}
            </select>
            {acts.length > 1 && <Button action="delete" small onClick={() => void save(acts.filter((entry) => entry.act !== item.act))} aria-label={`Retirar ${item.act}`}>Retirar</Button>}
          </li>
        ))}
      </ul>
      {pending && <p className="panel-error">Há ato sem setor de destino. Ele não move o processo até você escolher um.</p>}
      <form onSubmit={(event) => void add(event)}>
        <input value={draft.act} maxLength={80} placeholder="Outro ato, como Decisão" aria-label="Novo ato" onChange={(event) => setDraft({ ...draft, act: event.target.value })} />
        <select value={draft.sectorId} aria-label="Setor de destino do novo ato" onChange={(event) => setDraft({ ...draft, sectorId: event.target.value })}>
          <option value="">Vai para…</option>{options}
        </select>
        <Button action="add" type="submit" isDisabled={!draft.act.trim() || !draft.sectorId}>Adicionar ato</Button>
      </form>
      {message && <p className="panel-error" role="alert">{message}</p>}
    </section>
  );
}
