'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ALL_PROFILES, labelOf, REMEMBER_KEY, remembers, switchProfile, type Profile } from './profile-model';
import type { ThemeChoice } from './theme/theme';
import { useTheme } from './theme/use-theme';
import './profile-menu.css';

/** Lista da conta: perfil em uso, tema, sessões e Sair. Só é baixada quando a pessoa a abre. */
export default function ProfileMenu({ id, profiles, active, closing, busy, setBusy, onClose, onLogout, leaving, onNavigate, onHelp }: {
  id: string; profiles: readonly Profile[]; active: string | null; closing: boolean; busy: boolean; setBusy: (busy: boolean) => void;
  onClose: (focusTrigger?: boolean) => void; onLogout?: () => void; leaving: boolean; onNavigate?: () => void; onHelp?: () => void;
}) {
  const many = profiles.length > 1;
  const [failed, setFailed] = useState(false);
  const [remember, setRemember] = useState(remembers);

  async function choose(profileCode: string | null, label: string) {
    if (busy) return;
    if (profileCode === active) { onClose(true); return; }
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
    <div id={id} className={`profile-switcher__menu${closing ? ' is-leaving' : ''}`}>
      {many && <div role="radiogroup" aria-label="Perfil em uso" className="profile-switcher__options">
        {options.map((option) => {
          const checked = option.code === active;
          return (
            <button
              key={option.code ?? 'all'}
              type="button"
              role="radio"
              aria-checked={checked}
              disabled={busy || closing}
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
      <ThemeOptions disabled={closing} />
      {/* REI-845: onde a pessoa vê e encerra as próprias sessões. */}
      <Link className="profile-switcher__link" href="/minhas-sessoes" onNavigate={() => { onClose(); onNavigate?.(); }}>Minhas sessões</Link>
      {/* O foco volta ao botão da conta antes de a janela abrir: ao fechá-la, é para ele que o foco retorna. */}
      {onHelp && <button type="button" className="profile-switcher__link" disabled={closing} onClick={() => { onClose(true); onHelp(); }}>Ajuda</button>}
      {onLogout && <button type="button" className="profile-switcher__logout" disabled={leaving || busy || closing} onClick={onLogout}>Sair</button>}
      {failed && <p className="profile-switcher__error" role="alert">Não foi possível trocar. Tente de novo.</p>}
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
