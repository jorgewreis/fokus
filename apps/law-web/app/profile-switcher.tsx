'use client';

import Link from 'next/link';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { lawSend, roleNames, type LawAuthorizationView } from '../lib/law-api';
import type { ThemeChoice } from './theme/theme';
import { useTheme } from './theme/use-theme';
import './profile-switcher.css';

type Profile = NonNullable<LawAuthorizationView['availableProfiles']>[number];

const NOTICE_KEY = 'fokus-law.profile-switch-notice';
const REMEMBER_KEY = 'fokus-law.profile-remember';
/** A faixa de aviso depois da troca some sozinha em 5 segundos. */
export const SWITCH_NOTICE_MS = 5000;
const ALL_PROFILES = 'Todos os perfis';

const labelOf = (profile: Profile) => profile.profileName ?? roleNames[profile.role];

function remembers(): boolean {
  try { return window.localStorage.getItem(REMEMBER_KEY) !== '0'; } catch { return true; }
}

/** Escolhe o perfil em uso e recarrega a página: permissões, menu e dados passam a valer para o perfil escolhido. */
async function switchProfile(profileCode: string | null, label: string): Promise<void> {
  await lawSend('PUT', '/authorization/active-profile', { profileCode });
  try { window.sessionStorage.setItem(NOTICE_KEY, JSON.stringify({ at: Date.now(), profileCode, label })); } catch { /* sem armazenamento: só não mostra a faixa */ }
  window.location.reload();
}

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

/** Tempo da saída do seletor (opacidade e desfoque), em milissegundos. */
const LEAVE_MS = 160;

/**
 * Identidade no topo (avatar, nome e perfil em uso) como mini menu: abre logo abaixo do nome uma lista compacta,
 * que aparece e some com opacidade e desfoque (pedido do Jorge, 10/12/2026). Quem tem mais de um perfil troca
 * de perfil nela; o "Sair" fica no fim, exceto onde a tela já tem um botão próprio para isso (rodapé do menu, REI-876).
 */
export function ProfileSwitcher({ authorization, children, onLogout, leaving = false, onNavigate }: {
  authorization: LawAuthorizationView | null; children: ReactNode; onLogout?: () => void; leaving?: boolean; onNavigate?: () => void;
}) {
  const profiles = authorization?.availableProfiles ?? [];
  const many = profiles.length > 1;
  const active = authorization?.activeProfileCode ?? null;
  const root = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const [phase, setPhase] = useState<'closed' | 'open' | 'leaving'>('closed');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [remember, setRemember] = useState(remembers);
  const open = phase === 'open';

  const close = useCallback((focusTrigger = false) => {
    if (busy) return;
    setFailed(false);
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setPhase(reduced ? 'closed' : 'leaving');
    if (focusTrigger) trigger.current?.focus();
  }, [busy]);

  useEffect(() => {
    if (phase !== 'leaving') return undefined;
    const timer = window.setTimeout(() => setPhase('closed'), LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  useEffect(() => {
    if (!open) return undefined;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) close(); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); close(true); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [open, close]);

  const activeLabel = authorization && many ? activeProfileLabel(authorization) : null;

  async function choose(profileCode: string | null, label: string) {
    if (busy) return;
    if (profileCode === active) { close(true); return; }
    setBusy(true);
    setFailed(false);
    try {
      await switchProfile(profileCode, label);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  function changeRemember(next: boolean) {
    setRemember(next);
    try { window.localStorage.setItem(REMEMBER_KEY, next ? '1' : '0'); } catch { /* a preferência vale só nesta página */ }
  }

  const options: Array<{ code: string | null; label: string }> = [
    { code: null, label: ALL_PROFILES },
    ...profiles.map((profile) => ({ code: profile.profileCode, label: labelOf(profile) })),
  ];

  return (
    <span ref={root} className="profile-switcher">
      <button ref={trigger} type="button" className="profile-switcher__identity" aria-haspopup="true" aria-expanded={open}
        aria-controls={menuId} onClick={() => (open ? close() : setPhase('open'))}>
        {children}
        {/* O nome acessível começa pelo texto visível (WCAG 2.5.3, rótulo no nome) e acrescenta o que o botão faz. */}
        <span className="visually-hidden">{activeLabel ? `Perfil em uso: ${activeLabel}. ${onLogout ? 'Trocar de perfil ou sair' : 'Trocar de perfil'}` : 'Menu da sua conta'}</span>
        <span className="profile-switcher__chevron" aria-hidden="true" />
      </button>
      {phase !== 'closed' && (
        <div id={menuId} className={`profile-switcher__menu${phase === 'leaving' ? ' is-leaving' : ''}`}>
          {many && <div role="radiogroup" aria-label="Perfil em uso" className="profile-switcher__options">
            {options.map((option) => {
              const checked = option.code === active;
              return (
                <button
                  key={option.code ?? 'all'}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  disabled={busy || phase === 'leaving'}
                  className={`profile-switcher__option${checked ? ' is-active' : ''}`}
                  onClick={() => void choose(option.code, option.label)}
                >
                  {option.label}
                </button>
              );
            })}
          </div>}
          {many && (
            <label className="profile-switcher__remember">
              <input type="checkbox" checked={remember} onChange={(event) => changeRemember(event.target.checked)} />
              Lembrar no próximo acesso
            </label>
          )}
          <ThemeOptions disabled={phase === 'leaving'} />
          {/* REI-845: onde a pessoa vê e encerra as próprias sessões. */}
          <Link className="profile-switcher__link" href="/minhas-sessoes" onNavigate={() => { close(); onNavigate?.(); }}>Minhas sessões</Link>
          {onLogout && <button type="button" className="profile-switcher__logout" disabled={leaving || busy || phase === 'leaving'} onClick={onLogout}>Sair</button>}
          {failed && <p className="profile-switcher__error" role="alert">Não foi possível trocar. Tente de novo.</p>}
        </div>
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

const THEME_OPTIONS: ReadonlyArray<{ choice: ThemeChoice; label: string }> = [
  { choice: 'system', label: 'Sistema' },
  { choice: 'light', label: 'Claro' },
  { choice: 'dark', label: 'Escuro' },
];

/** Tema da tela, salvo na conta: "Sistema" segue o claro ou escuro do sistema operacional. */
function ThemeOptions({ disabled }: { disabled: boolean }) {
  const { choice, setChoice } = useTheme();
  return (
    <div role="radiogroup" aria-label="Tema" className="profile-switcher__theme">
      <span className="profile-switcher__theme-label" aria-hidden="true">Tema</span>
      {THEME_OPTIONS.map((option) => (
        <button key={option.choice} type="button" role="radio" aria-checked={choice === option.choice} disabled={disabled}
          className={`profile-switcher__theme-option${choice === option.choice ? ' is-active' : ''}`} onClick={() => setChoice(option.choice)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}
