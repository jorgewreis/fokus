'use client';

import { type LawProcessImportPreview, type LawProcessLinkKind, type LawProcessLinkSuggestion } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { lawSend } from '../../lib/law-api';
import { lawQuery } from '../../lib/law-query';
import { legalPriorityLabels } from './legal-priorities';
import { plainDate, secrecyLabel } from './labels';
import { Modal } from './process-people-block';
import { ProcessPicker } from './process-picker';
import { custodyLine, importCurrent, importDraft, importInput, linkFailure, refusalText, toggled, type ImportDraft } from './process-links-model';

/** Trazer dados: primeiro o processo de origem, depois a conferência do que vem. Nada é gravado antes de confirmar. */
export function LinkImportDialog({ cnj, initial, suggestions, onClose, onDone }: { cnj: string; initial: string | null; suggestions: readonly LawProcessLinkSuggestion[]; onClose: () => void; onDone: () => void }) {
  const [source, setSource] = useState<string | null>(initial);
  // Só quando a classe não diz qual processo veio antes: aí quem escolhe é a unidade.
  const [kind, setKind] = useState<LawProcessLinkKind | null>(null);
  const path = `/processes/${encodeURIComponent(cnj)}/links`;
  const pick = (next: string | null) => { setSource(next); setKind(null); };
  const query = useQuery({ ...lawQuery<LawProcessImportPreview>(`${path}/preview?cnj=${encodeURIComponent(source ?? '')}${kind ? `&kind=${kind}` : ''}`), enabled: source !== null, retry: false, staleTime: 0, gcTime: 0, refetchOnWindowFocus: false,
    placeholderData: (previous) => (previous?.cnj === source ? previous : undefined) });
  return (
    <Modal title={source ? 'Conferir antes de trazer' : 'De qual processo trazer?'} wide onClose={onClose}>
      {source === null ? (
        <div className="pd-modal-form">
          <ProcessPicker label="Outro processo da unidade" suggestions={suggestions} except={cnj} onPick={pick} />
          <div className="pd-modal-actions"><button type="button" className="fs-btn act-cancel" onClick={onClose}>Cancelar</button></div>
        </div>
      ) : query.isError ? (
        <div className="pd-modal-form">
          <p className="pd-error" role="alert">{linkFailure(query.error)}</p>
          <div className="pd-modal-actions"><button type="button" className="fs-btn act-back" onClick={() => pick(null)}>Escolher outro</button></div>
        </div>
      ) : !query.data ? <p className="pd-help" role="status">Lendo o processo…</p>
        : <>
          {query.data.kinds.length > 1 && (
            <div className="pd-modal-form"><label>O que ele é para este processo<select value={kind ?? query.data.kind} onChange={(event) => setKind(event.target.value as LawProcessLinkKind)}>
              {query.data.kinds.map((code) => <option key={code} value={code}>{kindLabels[code]}</option>)}</select></label></div>
          )}
          <Review key={`${query.data.cnj} ${query.data.kind}`} preview={query.data} reading={query.isPlaceholderData} path={path} onBack={() => pick(null)} onDone={onDone} onChanged={() => void query.refetch()} />
        </>}
    </Modal>
  );
}

const kindLabels: Readonly<Record<LawProcessLinkKind, string>> = { support: 'Processo de apoio: os dois seguem', succession: 'Fase anterior: a prisão e os crimes passam para cá', severance: '' };

function Review({ preview, reading, path, onBack, onDone, onChanged }: { preview: LawProcessImportPreview; reading: boolean; path: string; onBack: () => void; onDone: () => void; onChanged: () => void }) {
  const [kept, setDraft] = useState<ImportDraft>(() => importDraft(preview));
  const draft = importCurrent(kept, preview);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const change = (patch: Partial<ImportDraft>) => setDraft((current) => ({ ...importCurrent(current, preview), ...patch }));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || reading) return;
    setSaving(true); setError(null);
    try { await lawSend('POST', path, importInput(draft, preview)); onDone(); } catch (failure) {
      setError(linkFailure(failure)); setSaving(false);
      if ((failure as { code?: string }).code === 'process_link_changed') onChanged();
    }
  };
  const charges = preview.people.flatMap((person) => person.charges.map((charge) => ({ ...charge, person })));
  return (
    <form className="pd-modal-form pl-form" aria-label="Trazer dados" onSubmit={(event) => void submit(event)}>
      <p className="pd-current">{preview.className ?? 'Classe não informada'} <span className="pl-cnj">{preview.cnj}</span></p>
      <fieldset><legend>Pessoas</legend>
        {preview.people.length === 0 && <p className="pd-help">Este processo não tem pessoas cadastradas.</p>}
        {preview.people.map((person) => (
          <label key={person.personId} className="pl-check">
            <input type="checkbox" disabled={person.refusal !== null} checked={person.refusal === null && draft.people.has(person.personId)} onChange={(event) => change({ people: toggled(draft.people, person.personId, event.target.checked) })} />
            <span><strong>{person.fullName}</strong>
              <small>{person.refusal ? refusalText[person.refusal] : person.linked ? `Já está aqui como ${person.to}` : person.from === person.to ? person.to : <>{person.from} → <b>{person.to}</b></>}</small>
              {person.custody && <small>{custodyLine(person.custody)}: <b>passa para cá</b>, com o histórico</small>}
              {person.lists.map((list) => <small key={list}>{list}: <b>passa para cá</b></small>)}
            </span>
          </label>
        ))}
      </fieldset>
      {charges.length > 0 && (
        <fieldset><legend>Crimes</legend>
          <p className="pd-help">Vêm para conferir: a denúncia pode ter mudado a capitulação. Corrija depois, na aba Imputações. O registro anterior fica no processo de origem.</p>
          {charges.map((charge) => (
            <label key={charge.id} className="pl-check">
              <input type="checkbox" disabled={!draft.people.has(charge.person.personId)} checked={draft.charges.has(charge.id) && draft.people.has(charge.person.personId)} onChange={(event) => change({ charges: toggled(draft.charges, charge.id, event.target.checked) })} />
              <span><strong>{charge.title}</strong><small>{charge.person.fullName}</small><small>{[charge.reference, charge.factOn && `fato em ${plainDate(charge.factOn)}`].filter(Boolean).join(', ')}</small>
                {charge.exists && <small>Já cadastrado aqui: não é copiado, e o registro da origem se encerra.</small>}</span>
            </label>
          ))}
        </fieldset>
      )}
      {(preview.subjects.length > 0 || preview.priorities.length > 0 || preview.secrecy !== null || preview.kind === 'succession') && (
        <fieldset><legend>Processo</legend>
          {preview.kind === 'succession' && <Option checked={draft.archive} onChange={(archive) => change({ archive })} title="Arquivar a origem e apensar aqui" note="Sai dos alertas de processo parado. Para desfazer, mude a situação dela." />}
          {preview.secrecy !== null && <Option checked={draft.secrecy} onChange={(secrecy) => change({ secrecy })} title={`Passar este processo ao sigilo ${preview.secrecy}`} note={`É o da origem: ${secrecyLabel(preview.secrecy)}.`} />}
          {preview.subjects.length > 0 && <Option checked={draft.subjects} onChange={(subjects) => change({ subjects })} title="Copiar os assuntos" note={preview.subjects.join(' · ')} />}
          {preview.priorities.length > 0 && <Option checked={draft.priorities} onChange={(priorities) => change({ priorities })} title="Copiar as prioridades" note={preview.priorities.map((code) => legalPriorityLabels[code]).join(' · ')} />}
        </fieldset>
      )}
      <p className="pd-help">{preview.kind === 'support' ? 'O processo de apoio continua ativo, com as listas dele. ' : ''}Tarefas, expedições e andamentos ficam no processo de origem.</p>
      {error && <p className="pd-error" role="alert">{error}</p>}
      <div className="pd-modal-actions">
        <button type="button" className="fs-btn act-back" disabled={saving} onClick={onBack}>Voltar</button>
        <button type="submit" className="fs-btn act-confirm" disabled={saving || reading}>{saving ? 'Trazendo…' : 'Trazer os dados'}</button>
      </div>
    </form>
  );
}

export function Option({ checked, disabled = false, title, note, onChange }: { checked: boolean; disabled?: boolean; title: string; note: string; onChange: (checked: boolean) => void }) {
  return <label className="pl-check"><input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} /><span><strong>{title}</strong><small>{note}</small></span></label>;
}
