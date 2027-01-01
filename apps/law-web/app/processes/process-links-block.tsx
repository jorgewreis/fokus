'use client';

import type { LawProcessLinkItem, LawProcessLinks } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { lawSend } from '../../lib/law-api';
import { invalidateLaw, lawQuery } from '../../lib/law-query';
import { useLawSession } from '../session-context';
import { shortDate } from './labels';
import { Modal } from './process-people-block';
import { isSupport, linkFailure, linkNote, reasonOf } from './process-links-model';
import './process-links.css';

const LinkImportDialog = dynamic(() => import('./link-import-dialog').then((module) => module.LinkImportDialog), { ssr: false });
const SeveranceDialog = dynamic(() => import('./severance-dialog').then((module) => module.SeveranceDialog), { ssr: false });

/** Processos ligados (31/12/2026): a linha do flagrante à ação penal, o desmembrado e o de apoio, com o que dá para trazer de um para o outro. */
export function ProcessLinksBlock({ cnj, canCreate }: { cnj: string; canCreate: boolean }) {
  const { authorization } = useLawSession();
  const canEdit = canCreate && Boolean(authorization?.permissions.includes('person.read'));
  const path = `/processes/${encodeURIComponent(cnj)}/links`;
  const query = useQuery(lawQuery<LawProcessLinks>(path));
  // O cadastro com processo de origem abre a ficha já na conferência.
  const asked = useSearchParams().get('origem');
  const [importing, setImporting] = useState<string | true | null>(canEdit && asked ? asked : null);
  const [severing, setSevering] = useState(false);
  const [undoing, setUndoing] = useState<LawProcessLinkItem | null>(null);
  const done = () => { setImporting(null); setSevering(false); setUndoing(null); void Promise.all(['/processes', '/control-lists', '/people'].map((prefix) => invalidateLaw(prefix))); };
  const items = query.data?.items ?? [];
  const suggestions = query.data?.suggestions ?? [];
  if (!canEdit && items.length < 2) return null;
  const line = items.filter((item) => !isSupport(item));
  const support = items.filter(isSupport);
  const entry = (item: LawProcessLinkItem) => (
    <li key={item.linkId ?? item.cnj ?? `${item.relation}`} data-current={item.relation === 'current' || undefined}>
      <div className="pl-top"><strong>{item.cnj ? item.className ?? 'Classe não informada' : 'Processo com sigilo'}</strong>
        <span className="pd-chip">{item.relation === 'current' ? 'Este processo' : item.situation ?? (item.cnj ? 'Sem situação' : 'Restrito')}</span></div>
      {item.relation === 'current' ? null : item.cnj ? <Link className="pl-cnj" href={`/processos/${encodeURIComponent(item.cnj)}`}>{item.cnj}</Link> : <small>Seu perfil não abre este processo.</small>}
      {linkNote(item) && <small>{linkNote(item)}</small>}
      {reasonOf(item) && <small>{reasonOf(item)}</small>}
      {item.linkId && (item.since || canEdit) && <small className="pl-foot">{item.since && `Ligado em ${shortDate(item.since)}`}{canEdit && <button type="button" onClick={() => setUndoing(item)}>Desfazer ligação</button>}</small>}
    </li>
  );
  return (
    <section className="pl-block" aria-label="Processos ligados">
      <div className="pd-bar"><h3>Processos ligados</h3></div>
      {query.isError ? <p className="pd-error" role="alert">Não foi possível ler os processos ligados.</p> : items.length > 1 && (
        <>{line.length > 1 && <ol className="pl-line">{line.map(entry)}</ol>}
          {support.length > 0 && <><p className="pl-label">Apoio</p><ul className="pl-support">{support.map(entry)}</ul></>}</>
      )}
      {canEdit && suggestions.map((item) => (
        <p key={item.cnj} className="pl-suggestion"><span>{item.className ?? 'Outro processo'} <span className="pl-cnj">{item.cnj}</span> tem {item.common === 1 ? '1 pessoa' : `${item.common} pessoas`} deste processo.</span>
          <button type="button" className="fs-btn act-open act-sm" onClick={() => setImporting(item.cnj)}>Conferir</button></p>
      ))}
      {canEdit && query.data && items.length < 2 && suggestions.length === 0 && <p className="pd-help">Veio de um flagrante, de um inquérito ou de uma medida protetiva? Traga os dados de lá, sem cadastrar de novo.</p>}
      {canEdit && query.data && (
        <div className="pl-actions"><button type="button" className="fs-btn act-add" onClick={() => setImporting(true)}>Trazer dados</button>
          <button type="button" className="fs-btn act-advance" onClick={() => setSevering(true)}>Desmembrar</button></div>
      )}
      {importing && <LinkImportDialog cnj={cnj} initial={importing === true ? null : importing} suggestions={suggestions} onClose={() => setImporting(null)} onDone={done} />}
      {severing && <SeveranceDialog cnj={cnj} onClose={() => setSevering(false)} onDone={done} />}
      {undoing && <UndoDialog path={path} item={undoing} onClose={() => setUndoing(null)} onDone={done} />}
    </section>
  );
}

function UndoDialog({ path, item, onClose, onDone }: { path: string; item: LawProcessLinkItem; onClose: () => void; onDone: () => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = async () => {
    setSaving(true); setError(null);
    try { await lawSend('DELETE', `${path}/${encodeURIComponent(item.linkId!)}`); onDone(); } catch (failure) { setError(linkFailure(failure)); setSaving(false); }
  };
  return (
    <Modal title="Desfazer a ligação?" onClose={onClose}>
      <div className="pd-modal-form">
        <p className="pd-help">Os dois processos deixam de aparecer ligados. Pessoas, prisão, crimes e listas continuam onde estão agora, e a situação de cada processo não muda.</p>
        {error && <p className="pd-error" role="alert">{error}</p>}
        <div className="pd-modal-actions"><button type="button" className="fs-btn act-cancel" disabled={saving} onClick={onClose}>Cancelar</button>
          <button type="button" className="fs-btn act-delete" disabled={saving} onClick={() => void remove()}>Desfazer ligação</button></div>
      </div>
    </Modal>
  );
}
