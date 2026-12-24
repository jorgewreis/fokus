'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { lawSend, type LawAuthorizationView } from '../lib/law-api';
import { ALL_PROFILES, labelOf, NOTICE_KEY, remembers, switchProfile } from './profile-model';
import './profile-switcher.css';

/** A faixa de aviso depois da troca some sozinha em 5 segundos. */
export const SWITCH_NOTICE_MS = 5000;

/** Quem não pediu para lembrar a escolha volta a atuar com todos os perfis ao sair. */
export async function releaseActiveProfile(authorization: LawAuthorizationView | null | undefined): Promise<void> {
  if (!authorization?.activeProfileCode || remembers()) return;
  await lawSend('PUT', '/authorization/active-profile', { profileCode: null }).catch(() => undefined);
}

/** Nome do perfil em uso, ou "Todos os perfis" quando nenhum foi escolhido. */
export function activeProfileLabel(authorization: LawAuthorizationView): string {
  const profiles = authorization.availableProfiles ?? [];
  const active = authorization.activeProfileCode ?? null;
  return active ? labelOf(profiles.find((profile) => profile.profileCode === active) ?? profiles[0]!) : ALL_PROFILES;
}

// Sem o arquivo da lista (rede caída, versão nova publicada), avisa em vez de derrubar a página inteira.
const MenuUnavailable = ({ id }: { id: string }) => <span id={id} className="profile-switcher__failed" role="alert">Não foi possível abrir. Recarregue a página.</span>;
const loadMenu = () => import('./profile-menu').then((module) => module.default, () => MenuUnavailable);
const ProfileMenu = dynamic(loadMenu);

/** Tempo da saída do seletor (opacidade e desfoque), em milissegundos. */
const LEAVE_MS = 160;

/**
 * Identidade no topo (avatar, nome e perfil em uso) como mini menu: abre logo abaixo do nome uma lista compacta,
 * que aparece e some com opacidade e desfoque (pedido do Jorge, 10/12/2026). Quem tem mais de um perfil troca
 * de perfil nela; o "Sair" fica no fim, exceto onde a tela já tem um botão próprio para isso (rodapé do menu, REI-876).
 */
export function ProfileSwitcher({ authorization, children, onLogout, leaving = false, onNavigate, onHelp }: {
  authorization: LawAuthorizationView | null; children: ReactNode; onLogout?: () => void; leaving?: boolean; onNavigate?: () => void; onHelp?: () => void;
}) {
  const profiles = authorization?.availableProfiles ?? [];
  const many = profiles.length > 1;
  const active = authorization?.activeProfileCode ?? null;
  const root = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const [phase, setPhase] = useState<'closed' | 'open' | 'leaving'>('closed');
  const [busy, setBusy] = useState(false);
  const open = phase === 'open';

  const close = useCallback((focusTrigger = false) => {
    if (busy) return;
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setPhase(reduced ? 'closed' : 'leaving');
    if (focusTrigger) trigger.current?.focus();
  }, [busy]);

  useEffect(() => {
    if (phase !== 'leaving') return undefined;
    const timer = window.setTimeout(() => setPhase('closed'), LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  // Antes da pintura: quem vê a lista aberta já pode fechá-la com Esc, sem que a tecla chegue à gaveta do menu.
  useLayoutEffect(() => {
    if (!open) return undefined;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) close(); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); close(true); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [open, close]);

  const activeLabel = authorization && many ? activeProfileLabel(authorization) : null;

  return (
    <span ref={root} className="profile-switcher">
      <button ref={trigger} type="button" className="profile-switcher__identity" aria-haspopup="true" aria-expanded={open}
        aria-controls={menuId} onPointerEnter={() => { void loadMenu(); }} onClick={() => (open ? close() : setPhase('open'))}>
        {children}
        {/* O nome acessível começa pelo texto visível (WCAG 2.5.3, rótulo no nome) e acrescenta o que o botão faz. */}
        <span className="visually-hidden">{activeLabel ? `Perfil em uso: ${activeLabel}. ${onLogout ? 'Trocar de perfil ou sair' : 'Trocar de perfil'}` : 'Menu da sua conta'}</span>
        <span className="profile-switcher__chevron" aria-hidden="true" />
      </button>
      {phase !== 'closed' && (
        <ProfileMenu id={menuId} profiles={profiles} active={active} closing={phase === 'leaving'} busy={busy} setBusy={setBusy} onClose={close} onLogout={onLogout} leaving={leaving} onNavigate={onNavigate} onHelp={onHelp} />
      )}
    </span>
  );
}

type Notice = { at: number; profileCode: string | null; label: string };

function readNotice(): Notice | null {
  try {
    const raw = window.sessionStorage.getItem(NOTICE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Notice>;
    if (typeof parsed.at !== 'number' || typeof parsed.label !== 'string') return null;
    if (Date.now() - parsed.at >= SWITCH_NOTICE_MS) return null;
    return { at: parsed.at, label: parsed.label, profileCode: typeof parsed.profileCode === 'string' ? parsed.profileCode : null };
  } catch {
    return null;
  }
}

/** Faixa temporária logo após a troca: diz com qual perfil a pessoa passou a atuar e some em 5 segundos. */
export function ProfileSwitchNotice() {
  const [notice, setNotice] = useState<Notice | null>(readNotice);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => {
      try { window.sessionStorage.removeItem(NOTICE_KEY); } catch { /* nada a limpar */ }
      setNotice(null);
    }, Math.max(0, SWITCH_NOTICE_MS - (Date.now() - notice.at)));
    return () => window.clearTimeout(timer);
  }, [notice]);

  if (!notice) return null;
  const single = notice.profileCode !== null;
  return (
    <div className="profile-notice" role="status">
      <span>
        <strong>{single ? `Atuando como ${notice.label}.` : 'Atuando com todos os perfis.'}</strong>
        {' '}
        {single ? 'Troca registrada na auditoria. Valem só as permissões deste perfil.' : 'Troca registrada na auditoria. As permissões dos perfis valem somadas.'}
      </span>
      {single && (
        <button type="button" disabled={busy} onClick={() => { setBusy(true); void switchProfile(null, ALL_PROFILES).catch(() => setBusy(false)); }}>
          Voltar para todos os perfis
        </button>
      )}
    </div>
  );
}
