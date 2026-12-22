'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { LawNoticeBell as Bell } from '@fokus/contracts';
import { lawQuery } from '../lib/law-query';
import { BELL_PATH, bellLabel } from './notice-bell-model';
import './notice-bell.css';

// Central de avisos (REI-840): o sino fica no shell, fora de qualquer módulo. A API já entrega só o que a pessoa pode ver.
const REFRESH_MS = 60_000;
// Sem o arquivo do painel (rede caída, versão nova publicada), o sino avisa em vez de derrubar a página inteira.
const PanelUnavailable = () => <span className="notice-bell__failed" role="alert">Não foi possível abrir os avisos. Recarregue a página.</span>;
const loadPanel = () => import('./notice-bell-panel').then((module) => module.default, () => PanelUnavailable);
const NoticeBellPanel = dynamic(loadPanel);

export function NoticeBell() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const bell = useQuery({ ...lawQuery<Bell>(BELL_PATH), refetchInterval: REFRESH_MS });

  useEffect(() => {
    if (!open) return undefined;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); setOpen(false); trigger.current?.focus(); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [open]);

  const { badge, label } = bellLabel(bell.data?.unread ?? 0);

  return (
    <span ref={root} className="notice-bell">
      <button ref={trigger} type="button" className="notice-bell__trigger" aria-haspopup="true" aria-expanded={open}
        aria-controls="notice-bell-panel" onPointerEnter={() => { void loadPanel(); }} onClick={() => setOpen((value) => !value)}>
        <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {badge && <span className="notice-bell__badge" aria-hidden="true">{badge}</span>}
        <span className="visually-hidden">{label}</span>
      </button>
      {open && (
        <NoticeBellPanel data={bell.data} failed={bell.isError} onClose={() => setOpen(false)} />
      )}
    </span>
  );
}
