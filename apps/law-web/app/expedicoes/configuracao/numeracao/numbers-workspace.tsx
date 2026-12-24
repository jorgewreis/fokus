'use client';

import type { LawDocumentNumberList } from '@fokus/contracts';
import { Button, LoadingState, PageShell, StateCard } from '@fokus/ui';
import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { formatCourtDate } from '../../../../lib/dates';
import { LawApiError, lawSend } from '../../../../lib/law-api';
import { invalidateLaw, lawQuery, useWorkspaces } from '../../../../lib/law-query';
import { useLawSession } from '../../../session-context';
import '../../../tasks/tasks.css';
import './numbers.css';

const failures: Record<string, string> = {
  document_type_name_taken: 'Já existe um tipo de documento com esse nome.',
  invalid_document_type: 'Informe um nome de até 80 letras, sem espaços sobrando.',
  numbering_started: 'O setor já gerou número neste ano. O último número não muda mais.',
  sector_not_found: 'O setor não está mais ativo. Atualize a página.',
  permission_denied: 'Somente a chefia e o administrador alteram a numeração.',
};
const failureOf = (error: unknown): string => (error instanceof LawApiError ? failures[error.code] : undefined) ?? 'Não foi possível salvar. Tente novamente.';
const MAX_ROWS = 200;

export function NumbersWorkspace() {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('work.catalog.manage'));
  const [creating, setCreating] = useState(false);
  return (
    <PageShell className="tasks numbers">
      <header className="tasks-heading numbers-heading">
        <div>
          <h1>Numeração</h1>
          <p>Cada setor tem a sua contagem, que volta a 1 em 1º de janeiro. O número sai sozinho quando a tarefa é concluída.</p>
        </div>
        {allowed && <Button action="create" onClick={() => setCreating(true)}>Novo tipo de documento</Button>}
      </header>
      {allowed ? <NumbersBoard creating={creating} onCreating={setCreating} /> : (
        <StateCard title="Sem permissão para configurar a numeração">
          <p>Somente a chefia e o administrador veem e alteram a numeração dos documentos.</p>
        </StateCard>
      )}
    </PageShell>
  );
}

function NumbersBoard({ creating, onCreating }: { creating: boolean; onCreating: (open: boolean) => void }) {
  const spaces = useWorkspaces();
  const spaceId = spaces.data?.[0]?.id ?? '';
  const base = `/workspaces/${encodeURIComponent(spaceId)}`;
  const [typeId, setTypeId] = useState('');
  const [year, setYear] = useState<number | null>(null);
  const [notice, setNotice] = useState('');
  const search = new URLSearchParams({ ...(typeId ? { type: typeId } : {}), ...(year ? { year: String(year) } : {}) }).toString();
  const query = useQuery({ ...lawQuery<LawDocumentNumberList>(`${base}/document-numbers${search ? `?${search}` : ''}`), enabled: Boolean(spaceId), staleTime: 0, placeholderData: (previous) => previous });
  const list = query.data;

  if (spaces.data && !spaceId) return <StateCard title="Nenhum espaço de trabalho ativo"><p>A numeração aparece depois que o espaço de Expedições for criado.</p></StateCard>;
  if (!list) {
    return query.isError || spaces.isError ? <p className="panel-error" role="alert">Não foi possível carregar a numeração.</p>
      : <LoadingState variant="lines" label="Carregando a numeração…" count={5} />;
  }
  const type = list.types.find((item) => item.id === list.typeId);
  return (
    <>
      {notice && <p className="panel-note" role="status">{notice}</p>}
      {creating && <NewType base={base} onCancel={() => onCreating(false)} onCreated={(id, name) => { setTypeId(id); setYear(null); setNotice(`Tipo ${name} criado.`); onCreating(false); }} />}
      <div className="numbers-tabs" role="group" aria-label="Tipos de documento">
        {list.types.map((item) => <button key={item.id} type="button" aria-pressed={item.id === list.typeId} onClick={() => { setTypeId(item.id); setNotice(''); }}>{item.name}</button>)}
      </div>
      {list.counters.length === 0 ? <p className="panel-note">A unidade não tem setor ativo. Cadastre os setores em Sistema, Setores.</p> : (
        <ul className="numbers-counters" aria-label={`Contagem de ${type?.name ?? 'documentos'} por setor`}>
          {list.counters.map((counter) => (
            <Counter key={`${list.typeId}-${list.year}-${counter.sectorId}`} counter={counter} year={list.year} base={base} typeId={list.typeId} current={list.year === list.years[0]}
              onSaved={() => setNotice(`Contagem de ${counter.sector} salva.`)} />
          ))}
        </ul>
      )}
      <div className="numbers-title">
        <h2>Números de {list.year}</h2>
        {list.years.length > 1 && <label>Ano <select value={list.year} onChange={(event) => setYear(Number(event.target.value))}>{list.years.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>}
      </div>
      {list.numbers.length === 0 ? <p className="panel-note">Nenhum número gerado em {list.year}. Marque “Gera número ao concluir” em uma tarefa, em Modelos, para começar.</p> : (
        <table className="numbers-table">
          <thead><tr><th scope="col">Número</th><th scope="col">Setor</th><th scope="col">Processo</th><th scope="col">Quem concluiu</th><th scope="col">Data</th><th scope="col">Situação</th></tr></thead>
          <tbody>
            {list.numbers.map((item) => (
              <tr key={`${item.sector}-${item.number}`} data-cancelled={item.status === 'cancelled' || undefined}>
                <th scope="row">{item.number}/{list.year}</th>
                <td><span className="numbers-sector">{item.sector}</span></td>
                <td className="numbers-cnj">{item.cnj ?? 'Processo restrito'}</td>
                <td data-label="Quem concluiu">{item.issuedBy ?? 'Não informado'}</td>
                <td data-label="Data">{formatCourtDate(item.issuedAt)}</td>
                <td><span className="numbers-status">{item.status === 'cancelled' ? 'Cancelado' : 'Em uso'}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {list.numbers.length === MAX_ROWS && <p className="panel-note">Aparecem os {MAX_ROWS} mais recentes.</p>}
    </>
  );
}

function Counter({ counter, year, current, base, typeId, onSaved }: {
  counter: LawDocumentNumberList['counters'][number]; year: number; current: boolean; base: string; typeId: string; onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!value) { setProblem('Informe o último número usado.'); return; }
    setSaving(true); setProblem('');
    try {
      await lawSend('PUT', `${base}/document-types/${encodeURIComponent(typeId)}/start`, { sectorId: counter.sectorId, lastNumber: Number(value) });
      await invalidateLaw(`${base}/document-numbers`);
      setEditing(false); onSaved();
    } catch (error) { setProblem(failureOf(error)); } finally { setSaving(false); }
  }
  return (
    <li>
      <h2>{counter.sector}</h2>
      {counter.editable && !editing && <button type="button" className="fs-btn act-edit act-sm act-only" title="Informar o último número" aria-label={`Informar o último número de ${counter.sector}`}
        onClick={() => { setValue(counter.last ? String(counter.last) : ''); setEditing(true); }} />}
      {editing ? (
        <form aria-label={`Último número de ${counter.sector}`} onSubmit={(event) => void submit(event)}>
          <label>Último número já usado em {year}
            <input value={value} autoFocus inputMode="numeric" maxLength={6} autoComplete="off" onChange={(event) => setValue(event.target.value.replace(/\D/g, ''))} />
          </label>
          {problem && <p className="panel-error" role="alert">{problem}</p>}
          <div className="numbers-actions"><Button action="cancel" onClick={() => setEditing(false)} isDisabled={saving}>Cancelar</Button><Button action="confirm" type="submit" isDisabled={saving}>Salvar</Button></div>
        </form>
      ) : <>
        <strong>{counter.last ? `${counter.last}/${year}` : 'Nenhum'}</strong>
        <p>{counter.last ? 'Último número.' : `Ainda sem número em ${year}.`}{current ? ` O próximo é o ${counter.last + 1}.` : ''}</p>
      </>}
    </li>
  );
}

function NewType({ base, onCancel, onCreated }: { base: string; onCancel: () => void; onCreated: (id: string, name: string) => void }) {
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    const clean = name.trim().replace(/\s+/g, ' ');
    if (!clean) { setProblem('Informe o nome do tipo de documento.'); return; }
    setSaving(true); setProblem('');
    try {
      const created = await (await lawSend('POST', `${base}/document-types`, { name: clean })).json() as { id: string; name: string };
      await invalidateLaw(`${base}/document-types`);
      onCreated(created.id, created.name);
    } catch (error) { setProblem(failureOf(error)); setSaving(false); }
  }
  return (
    <form className="numbers-new" aria-label="Novo tipo de documento" onSubmit={(event) => void submit(event)}>
      <label>Nome do tipo de documento<input value={name} autoFocus maxLength={80} autoComplete="off" placeholder="Ex.: Mandado" onChange={(event) => setName(event.target.value)} /></label>
      {problem && <p className="panel-error" role="alert">{problem}</p>}
      <div className="numbers-actions"><Button action="cancel" onClick={onCancel} isDisabled={saving}>Cancelar</Button><Button action="create" type="submit" isDisabled={saving}>Criar tipo</Button></div>
    </form>
  );
}
