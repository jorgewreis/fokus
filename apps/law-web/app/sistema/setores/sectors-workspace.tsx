'use client';

import Button from '../../action-button';
import { LoadingState, PageShell } from '@fokus/ui';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { LawSector, LawSectorHealth, LawSectorInput, LawUnitMember, LawWorkSpaceSummary } from '@fokus/contracts';
import { LawApiError, lawGet, lawSend } from '../../../lib/law-api';
import { useLawSession } from '../../session-context';
import '../../tasks/tasks.css';
import './sectors.css';

const healthLabels: Record<LawSectorHealth, string> = { complete: 'Completo', no_deputy: 'Sem suplente', no_responsible: 'Sem responsável' };
const healthClasses: Record<LawSectorHealth, string> = { complete: 'sectors-tag--ok', no_deputy: 'sectors-tag--mut', no_responsible: 'sectors-tag--warn' };

const failures: Record<string, string> = {
  sector_name_taken: 'Já existe um setor com esse nome.',
  sector_in_use: 'Este setor já aparece em expedições: o nome não pode mudar. Arquive-o e crie outro, se for o caso.',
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
        <p>Cada setor tem responsável, suplente e fila. Todo cartório começa com Cartório e Gabinete. Um setor nunca é excluído: é arquivado.</p>
      </header>
      {allowed ? <><SectorsBoard /><MoveActs /></> : (
        <section className="route-state fs-card" role="status">
          <h2>Sem permissão para configurar os setores</h2>
          <p>Somente a chefia e o administrador cadastram setores.</p>
        </section>
      )}
    </PageShell>
  );
}

type Draft = { name: string; headTitle: string; responsible: string; deputy: string; queue: string[] };
const blank: Draft = { name: '', headTitle: '', responsible: '', deputy: '', queue: [] };
const draftOf = (sector: LawSector): Draft => ({
  name: sector.name, headTitle: sector.headTitle ?? '', responsible: sector.responsible?.subject ?? '', deputy: sector.deputy?.subject ?? '', queue: sector.queue.map((member) => member.subject),
});

function SectorsBoard() {
  const [spaceId, setSpaceId] = useState('');
  const [sectors, setSectors] = useState<LawSector[] | null>(null);
  const [members, setMembers] = useState<LawUnitMember[]>([]);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<string | 'new'>('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    lawGet<LawWorkSpaceSummary[]>('/workspaces').then(
      (spaces) => { if (active) { if (spaces[0]) setSpaceId(spaces[0].id); else setFailed(true); } },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!spaceId) return undefined;
    let active = true;
    const base = `/workspaces/${encodeURIComponent(spaceId)}`;
    Promise.all([lawGet<LawSector[]>(`${base}/sectors`), lawGet<LawUnitMember[]>(`${base}/members`)]).then(
      ([loaded, people]) => { if (active) { setSectors(loaded); setMembers(people); setFailed(false); } },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [spaceId, revision]);

  const reload = useCallback(() => setRevision((current) => current + 1), []);
  if (failed) return <p className="panel-error" role="alert">Não foi possível carregar os setores.</p>;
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
            <Button appearance="primary" onClick={() => setSelected('new')}>Novo setor</Button>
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
                    <Button appearance="subtle" onClick={() => move(index, -1)} isDisabled={index === 0} aria-label={`Subir ${nameOf(subject)} na fila`}>Subir</Button>
                    <Button appearance="subtle" onClick={() => move(index, 1)} isDisabled={index === draft.queue.length - 1} aria-label={`Descer ${nameOf(subject)} na fila`}>Descer</Button>
                    <Button appearance="subtle" onClick={() => setDraft({ ...draft, queue: draft.queue.filter((item) => item !== subject) })} aria-label={`Retirar ${nameOf(subject)} da fila`}>Retirar</Button>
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
            <Button isDisabled={!pick} onClick={() => { setDraft({ ...draft, queue: [...draft.queue, pick] }); setPick(''); }}>Incluir na fila</Button>
          </div>
        )}
      </section>
      {sector && <p className="sectors-note">{sector.inUse > 0 ? `Usado em ${sector.inUse} ${sector.inUse === 1 ? 'expedição' : 'expedições'}: não pode ser excluído, só arquivado, e o nome não muda.` : 'Setor nunca é excluído, só arquivado.'}</p>}
      {error && <p className="panel-error" role="alert">{error}</p>}
      {!archived && (
        <div className="sectors-actions">
          {sector && <Button isDisabled={saving} onClick={() => void run(async () => { await lawSend('DELETE', `${base}/${encodeURIComponent(sector.id)}`); onArchived(); })}>Arquivar</Button>}
          <Button type="submit" appearance="primary" isDisabled={saving || !valid}>Salvar</Button>
        </div>
      )}
    </form>
  );
}

/** Atos que movem o processo do Gabinete para o Cartório (REI-683). Valem para modelos e para nova consulta ao DataJud. */
function MoveActs() {
  const [acts, setActs] = useState<Array<{ act: string; enabled: boolean }> | null>(null);
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    lawGet<{ acts: Array<{ act: string; enabled: boolean }> }>('/sector-move-acts').then((result) => { if (live) setActs(result.acts); }, () => { if (live) setMessage('Não foi possível carregar os atos.'); });
    return () => { live = false; };
  }, []);
  async function save(next: Array<{ act: string; enabled: boolean }>) {
    setMessage(null);
    try {
      await lawSend('PUT', '/sector-move-acts', { acts: next });
      setActs(next);
    } catch { setMessage('Não foi possível salvar. Confira se o ato já não está na lista.'); }
  }
  if (!acts) return message ? <p className="panel-error" role="alert">{message}</p> : null;
  return (
    <section className="tasks-panel sectors-acts" aria-label="Atos que movem o processo">
      <h2>Atos que movem o processo para o Cartório</h2>
      <p className="panel-note">Quando um modelo ou uma nova consulta ao DataJud traz um destes atos, o processo vai do Gabinete para o Cartório. O caminho inverso é sempre manual.</p>
      <ul className="sectors-acts-list">
        {acts.map((item) => (
          <li key={item.act}>
            <label><input type="checkbox" checked={item.enabled} onChange={() => void save(acts.map((entry) => entry.act === item.act ? { ...entry, enabled: !entry.enabled } : entry))} /> {item.act}</label>
            {acts.length > 1 && <Button onClick={() => void save(acts.filter((entry) => entry.act !== item.act))} aria-label={`Retirar ${item.act}`}>Retirar</Button>}
          </li>
        ))}
      </ul>
      <form onSubmit={(event: FormEvent) => { event.preventDefault(); const name = draft.trim(); if (name) { void save([...acts, { act: name, enabled: true }]); setDraft(''); } }}>
        <input value={draft} maxLength={80} placeholder="Outro ato, como Decisão" aria-label="Novo ato" onChange={(event) => setDraft(event.target.value)} />
        <Button type="submit">Adicionar ato</Button>
      </form>
      {message && <p className="panel-error" role="alert">{message}</p>}
    </section>
  );
}
