import type { LawAuthorizationView } from '../../lib/law-api';
import { ProfileSwitcher } from '../profile-switcher';

export type NavIdentity = {
  name: string; role: string; unit: string;
  authorization: LawAuthorizationView | null; logout: () => void; leaving: boolean;
};

export function initials(name: string): string {
  const parts = name.split(' ').filter(Boolean);
  return [parts[0], parts.length > 1 ? parts.at(-1) : undefined]
    .map((part) => part?.[0] ?? '')
    .join('')
    .toUpperCase();
}

/** Quem está na sessão, logo abaixo da marca. Abre a troca de perfil e o tema; o Sair tem botão próprio no rodapé do menu. */
export function NavUserCard({ identity, onNavigate }: { identity: NavIdentity; onNavigate?: () => void }) {
  return (
    <div className="law-navigation__profile" role="group" aria-label="Sua sessão">
      <ProfileSwitcher authorization={identity.authorization} onNavigate={onNavigate}>
        <span className="law-navigation__avatar" aria-hidden="true">{initials(identity.name)}</span>
        <span className="law-navigation__identity">
          <strong>{identity.name}</strong><small>{identity.role} • {identity.unit}</small>
        </span>
      </ProfileSwitcher>
    </div>
  );
}
