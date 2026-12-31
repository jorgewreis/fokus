'use client';

import type { LawProcessLinkSuggestion, LawProcessList } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { lawQuery } from '../../lib/law-query';
import { useDebouncedValue } from '../../lib/use-debounced-value';
import './process-links.css';

const common = (count: number) => (count === 1 ? '1 pessoa em comum' : `${count} pessoas em comum`);

/** Escolha de um processo da unidade, pelo número ou pelo nome da parte. As sugestões vêm primeiro. `except` é o processo que está sendo ligado. */
export function ProcessPicker({ label, suggestions = [], except, onPick }: { label: string; suggestions?: readonly LawProcessLinkSuggestion[]; except?: string; onPick: (cnj: string) => void }) {
  const [text, setText] = useState('');
  const term = useDebouncedValue(text.trim(), text.trim() ? 300 : 0);
  const searching = term.length >= 3;
  const query = useQuery({ ...lawQuery<LawProcessList>(`/processes?q=${encodeURIComponent(term)}&limit=6`), enabled: searching });
  const found = searching ? (query.data?.processes ?? []).filter((process) => process.cnj !== except) : [];
  const option = (cnj: string, className: string | null, note: string | null) => (
    <li key={cnj}><button type="button" onClick={() => onPick(cnj)}><strong>{className ?? 'Classe não informada'}</strong><span className="pl-cnj">{cnj}</span>{note && <small>{note}</small>}</button></li>
  );
  return (
    <div className="pl-picker">
      {!searching && suggestions.length > 0 && (
        <><p className="pl-label">Sugeridos</p>
          <ul>{suggestions.map((item) => option(item.cnj, item.className, `${common(item.common)}${item.kind === 'support' ? '. Serve de apoio e continua ativo' : ''}`))}</ul></>
      )}
      <label>{label}<input type="search" value={text} maxLength={100} placeholder="Número ou nome da parte" onChange={(event) => setText(event.target.value)}
        // A busca pode estar dentro do cadastro: Enter não o envia.
        onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }} /></label>
      {searching && (query.isPending ? <p className="pd-help" role="status">Procurando…</p> : query.isError ? <p className="pd-error" role="alert">Não foi possível procurar. Tente de novo.</p>
        : found.length === 0 ? <p className="pd-help" role="status">Nenhum processo encontrado.</p> : <ul>{found.map((process) => option(process.cnj, process.className, null))}</ul>)}
    </div>
  );
}
