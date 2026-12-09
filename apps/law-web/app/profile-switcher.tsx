'use client';

import { useEffect, useState } from 'react';
import { FloatingMenu } from './floating-menu';
import { lawSend, roleNames, type LawAuthorizationView } from '../lib/law-api';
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

export function ProfileSwitcher({ authorization }: { authorization: LawAuthorizationView }) {
  const profiles = authorization.availableProfiles ?? [];
  const active = authorization.activeProfileCode ?? null;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [remember, setRemember] = useState(remembers);
  if (profiles.length < 2) return null;
  const activeLabel = active ? labelOf(profiles.find((profile) => profile.profileCode === active) ?? profiles[0]!) : ALL_PROFILES;

  async function choose(profileCode: string | null, label: string, close: () => void) {
    if (busy) return;
    if (profileCode === active) { close(); return; }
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

  const options: Array<{ code: string | null; label: string; hint: string }> = [
    { code: null, label: ALL_PROFILES, hint: 'Soma das permissões de cada perfil' },
    ...profiles.map((profile) => ({ code: profile.profileCode, label: labelOf(profile), hint: 'Só o que este perfil pode' })),
  ];

  return (
    <FloatingMenu
      label={`Perfil em uso: ${activeLabel}. Trocar de perfil`}
      triggerClassName="profile-switcher__trigger"
      triggerContent={<><span className="profile-switcher__prefix">Atuando como:</span> <strong>{activeLabel}</strong><span className="profile-switcher__chevron" aria-hidden="true" /></>}
      menuClassName="profile-switcher__menu"
      menuRole="dialog"
      menuWidth={340}
      panelLabel="Atuando como"
    >
      {({ close }) => (
        <>
          <p className="profile-switcher__heading">Atuando como</p>
          <div role="radiogroup" aria-label="Perfil em uso" className="profile-switcher__options">
            {options.map((option) => {
              const checked = option.code === active;
              return (
                <button
                  key={option.code ?? 'all'}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  disabled={busy}
                  className={`profile-switcher__option${checked ? ' is-active' : ''}`}
                  onClick={() => void choose(option.code, option.label, close)}
                >
                  <span className="profile-switcher__radio" aria-hidden="true" />
                  <span><strong>{option.label}</strong><small>{option.hint}</small></span>
                </button>
              );
            })}
          </div>
          <label className="profile-switcher__remember">
            <input type="checkbox" checked={remember} onChange={(event) => changeRemember(event.target.checked)} />
            Lembrar minha escolha no próximo acesso
          </label>
          {failed && <p className="profile-switcher__error" role="alert">Não foi possível trocar de perfil. Tente novamente.</p>}
        </>
      )}
    </FloatingMenu>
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
