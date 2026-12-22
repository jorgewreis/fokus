import { lawSend, roleNames, type LawAuthorizationView } from '../lib/law-api';

export type Profile = NonNullable<LawAuthorizationView['availableProfiles']>[number];

export const NOTICE_KEY = 'fokus-law.profile-switch-notice';
export const REMEMBER_KEY = 'fokus-law.profile-remember';
export const ALL_PROFILES = 'Todos os perfis';

export const labelOf = (profile: Profile) => profile.profileName ?? roleNames[profile.role];

export function remembers(): boolean {
  try { return window.localStorage.getItem(REMEMBER_KEY) !== '0'; } catch { return true; }
}

/** Escolhe o perfil em uso e recarrega a página: permissões, menu e dados passam a valer para o perfil escolhido. */
export async function switchProfile(profileCode: string | null, label: string): Promise<void> {
  await lawSend('PUT', '/authorization/active-profile', { profileCode });
  try { window.sessionStorage.setItem(NOTICE_KEY, JSON.stringify({ at: Date.now(), profileCode, label })); } catch { /* sem armazenamento: só não mostra a faixa */ }
  window.location.reload();
}
