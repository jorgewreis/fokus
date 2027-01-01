'use client';

import { isValidCnjNumber, LAW_SEVERANCE_REASONS, LAW_SEVERANCE_REASON_LABELS, type LawProcessSeveranceView, type LawSeveranceReason } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { lawSend } from '../../lib/law-api';
import { lawQuery } from '../../lib/law-query';
import { Option } from './link-import-dialog';
import { Modal } from './process-people-block';
import { custodyLine, linkFailure, refusalText, severanceCurrent, severanceDraft, severanceInput, severanceProblem, toggled, type SeveranceDraft } from './process-links-model';

/** Desmembramento (CPP, art. 80): réu por réu, quem fica e quem vai. Os dois processos seguem. */
export function SeveranceDialog({ cnj, onClose, onDone }: { cnj: string; onClose: () => void; onDone: () => void }) {
  const path = `/processes/${encodeURIComponent(cnj)}/severance`;
  const query = useQuery({ ...lawQuery<LawProcessSeveranceView>(path), staleTime: 0, gcTime: 0, refetchOnWindowFocus: false });
  return (
    <Modal title="Desmembrar o processo" wide onClose={onClose}>
      {query.isError ? <p className="pd-error" role="alert">Não foi possível ler os réus do processo. Tente de novo.</p>
        : !query.data ? <p className="pd-help" role="status">Lendo os réus…</p>
          : query.data.defendants.length < 2 ? (
            <div className="pd-modal-form"><p className="pd-help">O desmembramento separa réus, e este processo tem {query.data.defendants.length === 1 ? 'só um' : 'nenhum'}. Vincule os réus na aba Pessoas.</p>
              <div className="pd-modal-actions"><button type="button" className="fs-btn act-cancel" onClick={onClose}>Fechar</button></div></div>
          ) : <Split view={query.data} path={path} onClose={onClose} onDone={onDone} onChanged={() => void query.refetch()} />}
    </Modal>
  );
}

function Split({ view, path, onClose, onDone, onChanged }: { view: LawProcessSeveranceView; path: string; onClose: () => void; onDone: () => void; onChanged: () => void }) {
  const [kept, setDraft] = useState<SeveranceDraft>(() => severanceDraft(view));
  const draft = severanceCurrent(kept, view);
  const [listId, setListId] = useState(view.lists.find((list) => list.suggested)?.id ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const change = (patch: Partial<SeveranceDraft>) => setDraft((current) => ({ ...current, ...patch }));
  const suspend = (personId: string, on: boolean) => { const { [personId]: _gone, ...rest } = draft.suspended; change({ suspended: on ? { ...rest, [personId]: { startedOn: '', list: Boolean(listId) } } : rest }); };
  const valid = isValidCnjNumber(draft.cnj.trim());
  const complete = draft.cnj.replace(/\D/g, '').length >= 20;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const problem = valid ? severanceProblem(draft, view) : 'Informe o número do novo processo.';
    if (problem) { setError(problem); return; }
    setSaving(true); setError(null);
    try { await lawSend('POST', path, severanceInput(draft, listId || null)); onDone(); } catch (failure) {
      setError(linkFailure(failure)); setSaving(false);
      if ((failure as { code?: string }).code === 'process_link_changed') onChanged();
    }
  };
  return (
    <form className="pd-modal-form pl-form" aria-label="Desmembrar" onSubmit={(event) => void submit(event)}>
      <label>Número do novo processo<input inputMode="numeric" value={draft.cnj} maxLength={25} aria-invalid={complete && !valid} onChange={(event) => change({ cnj: event.target.value })} /></label>
      {complete && !valid && <p className="pd-error" role="alert">Número CNJ inválido: o dígito verificador não confere.</p>}
      <label>Motivo<select value={draft.reason} onChange={(event) => change({ reason: event.target.value as LawSeveranceReason })}>
        {LAW_SEVERANCE_REASONS.map((reason) => <option key={reason} value={reason}>{LAW_SEVERANCE_REASON_LABELS[reason]}</option>)}</select></label>
      <fieldset><legend>Réus</legend>
        {view.defendants.map((person) => {
          const leaving = draft.leaving.has(person.personId);
          const suspended = draft.suspended[person.personId];
          return (
            <div key={person.personId} className="pl-defendant" role="group" aria-label={person.fullName}>
              <strong>{person.fullName}</strong>
              {person.custody && <small>{custodyLine(person.custody)}</small>}
              {person.lists.map((list) => <small key={list}>{list}</small>)}
              {person.refusal && <small>{refusalText[person.refusal]}</small>}
              <div className="pl-side">
                <label><input type="radio" name={`side-${person.personId}`} checked={!leaving} onChange={() => change({ leaving: toggled(draft.leaving, person.personId, false) })} /><span>Fica neste</span></label>
                <label><input type="radio" name={`side-${person.personId}`} checked={leaving} disabled={person.refusal !== null} onChange={() => change({ leaving: toggled(draft.leaving, person.personId, true) })} /><span>Vai para o novo</span></label>
              </div>
              {draft.reason === 'absent' && (
                <>
                  <Option checked={Boolean(suspended)} onChange={(on) => suspend(person.personId, on)} title="Suspenso por citação em edital" note="Suspende a prescrição só deste réu (CPP, art. 366)." />
                  {suspended && <label>Suspenso desde<input type="date" required max={view.today} value={suspended.startedOn} onChange={(event) => change({ suspended: { ...draft.suspended, [person.personId]: { ...suspended, startedOn: event.target.value } } })} /></label>}
                </>
              )}
            </div>
          );
        })}
      </fieldset>
      {draft.reason === 'absent' && Object.keys(draft.suspended).length > 0 && view.lists.length > 0 && (
        <label>Lista de controle dos suspensos<select value={listId} onChange={(event) => { const next = event.target.value; setListId(next);
          change({ suspended: Object.fromEntries(Object.entries(draft.suspended).map(([personId, item]) => [personId, { ...item, list: Boolean(next) }])) }); }}>
          <option value="">Não incluir em lista</option>{view.lists.map((list) => <option key={list.id} value={list.id}>{list.name}</option>)}</select></label>
      )}
      {view.others.length > 0 && (
        <fieldset><legend>Vão também para o novo</legend>
          <p className="pd-help">Continuam neste e entram no outro. Advogado e Defensor começam desmarcados: marque os de quem vai.</p>
          {view.others.map((person) => <Option key={person.personId} disabled={person.refusal !== null} checked={draft.others.has(person.personId)} onChange={(on) => change({ others: toggled(draft.others, person.personId, on) })} title={person.fullName} note={person.refusal ? refusalText[person.refusal] : person.role} />)}
        </fieldset>
      )}
      <p className="pd-help">Prisão, crimes e listas acompanham cada réu. Tarefas, expedições e andamentos ficam neste processo.</p>
      {error && <p className="pd-error" role="alert">{error}</p>}
      <div className="pd-modal-actions">
        <button type="button" className="fs-btn act-cancel" disabled={saving} onClick={onClose}>Cancelar</button>
        <button type="submit" className="fs-btn act-confirm" disabled={saving}>{saving ? 'Desmembrando…' : 'Desmembrar'}</button>
      </div>
    </form>
  );
}
