'use client';

import Button from '@atlaskit/button/default/button';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  clearLoginRedirectMark,
  LawApiError,
  lawGet,
  lawSend,
  roleNames,
  type LawAuthorizationView,
  type LawSessionView,
} from '../lib/law-api';
import { LawSessionContext, type LawSessionContextValue } from './session-context';

const SIGNED_OUT_PATH = '/signed-out';

const navigation: readonly { href: string; label: string; mark: string; permission?: string }[] = [
  { href: '/central', label: 'Central', mark: 'C', permission: 'work.read' },
  { href: '/tasks', label: 'Gestão de Expedições', mark: 'G', permission: 'work.read' },
  { href: '/analytics', label: 'Central analítica', mark: 'C', permission: 'work.read' },
  { href: '/spaces', label: 'Espaços e etapas', mark: 'E', permission: 'work.catalog.manage' },
  { href: '/templates', label: 'Modelos de expedição', mark: 'M', permission: 'work.catalog.manage' },
  { href: '/rules', label: 'Regras de alocação', mark: 'R', permission: 'work.catalog.manage' },
  { href: '/hierarchy', label: 'Hierarquia de tipos', mark: 'H', permission: 'work.catalog.manage' },
  { href: '/settings/permissions', label: 'Pessoas e permissões', mark: 'P' },
  { href: '/audit', label: 'Auditoria', mark: 'A', permission: 'audit.read' },
];

type SessionState =
  | { status: 'loading' }
  | { status: 'ready'; value: LawSessionContextValue }
  | { status: 'signed-out' }
  | { status: 'unconfigured' }
  | { status: 'unavailable' };

async function loadSession(): Promise<LawSessionContextValue> {
  const session = await lawGet<LawSessionView>('/auth/session');
  const authorization = await lawGet<LawAuthorizationView>('/auth/authorization').catch((error: unknown) => {
    if (error instanceof LawApiError && error.status === 403) return null;
    throw error;
  });
  return { session, authorization };
}

function stateFor(error: unknown): SessionState {
  if (error instanceof LawApiError && error.status === 401) return { status: 'signed-out' };
  if (error instanceof LawApiError && error.code === 'api_not_configured') return { status: 'unconfigured' };
  return { status: 'unavailable' };
}

function initials(name: string): string {
  const parts = name.split(' ').filter(Boolean);
  return [parts[0], parts.length > 1 ? parts.at(-1) : undefined]
    .map((part) => part?.[0] ?? '')
    .join('')
    .toUpperCase();
}

function NavigationLinks({ pathname, permissions }: { pathname: string; permissions: readonly string[] }) {
  return (
    <ul className="app-navigation__list">
      {navigation.filter((item) => !item.permission || permissions.includes(item.permission)).map((item) => {
        const current = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <li key={item.href}>
            <Link className={`app-navigation__link${current ? ' is-active' : ''}`} href={item.href} aria-current={current ? 'page' : undefined}>
              <span className="app-navigation__mark" aria-hidden="true">{item.mark}</span>
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function SessionNotice({ state, onRetry }: { state: Exclude<SessionState, { status: 'ready' }>; onRetry: () => void }) {
  if (state.status === 'loading') {
    return <div className="route-state fs-card" role="status"><span className="route-state__spinner" aria-hidden="true" /> Carregando sua sessão…</div>;
  }
  if (state.status === 'signed-out') {
    return (
      <section className="route-state fs-card" role="alert">
        <h2>Entre para continuar</h2>
        <p>Sua sessão não foi reconhecida. Entre pelo Fokus Cloud; depois do login você volta para cá.</p>
        <a className="fs-btn fs-btn-primary" href="/auth/login" target="_top">Entrar</a>
      </section>
    );
  }
  if (state.status === 'unconfigured') {
    return <section className="route-state fs-card" role="alert"><h2>Serviço não configurado</h2><p>O endereço da API do Fokus Law não foi definido nesta instalação.</p></section>;
  }
  return (
    <section className="route-state fs-card" role="alert">
      <h2>Não foi possível carregar sua sessão</h2>
      <p>O serviço do Fokus Law não respondeu. Nenhuma informação foi alterada.</p>
      <Button appearance="primary" onClick={onRetry}>Tentar novamente</Button>
    </section>
  );
}

function SessionShell({ pathname, children }: { pathname: string; children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [logoutFailed, setLogoutFailed] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    let active = true;
    loadSession().then(
      (value) => {
        if (!active) return;
        clearLoginRedirectMark();
        setState({ status: 'ready', value });
      },
      (error: unknown) => { if (active) setState(stateFor(error)); },
    );
    return () => { active = false; };
  }, [attempt]);

  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((current) => current + 1);
  }, []);

  async function logout() {
    setLeaving(true);
    setLogoutFailed(false);
    try {
      await lawSend('POST', '/auth/logout');
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load discards the session data in memory
      window.location.assign(SIGNED_OUT_PATH);
    } catch (error) {
      // An already expired session is redirected to the login by the API client.
      if (!(error instanceof LawApiError && error.status === 401)) setLogoutFailed(true);
      setLeaving(false);
    }
  }

  const ready = state.status === 'ready' ? state.value : null;
  const userName = ready?.session.displayName ?? 'Sem nome cadastrado';
  const role = ready?.authorization ? roleNames[ready.authorization.role] : 'Sem perfil na unidade';

  return (
    <Frame
      pathname={pathname}
      permissions={ready?.authorization?.moduleEnabled ? ready.authorization.permissions : []}
      unit={ready ? ready.session.unitName ?? 'Unidade sem nome cadastrado' : null}
      user={ready && (
        <div className="app-topbar__user" role="group" aria-label="Sua sessão">
          <span className="app-topbar__avatar" aria-hidden="true">{ready.session.displayName ? initials(ready.session.displayName) : '?'}</span>
          <span className="app-topbar__identity"><strong>{userName}</strong><small>{role} · {ready.session.userIdentifier}</small></span>
          <Button appearance="subtle" onClick={logout} isDisabled={leaving}>Sair</Button>
        </div>
      )}
    >
      {logoutFailed && <p className="shell-alert" role="alert">Não foi possível sair. Tente novamente.</p>}
      {state.status === 'ready'
        ? <LawSessionContext.Provider value={state.value}>{children}</LawSessionContext.Provider>
        : <SessionNotice state={state} onRetry={retry} />}
    </Frame>
  );
}

type FrameProps = { pathname: string; unit: string | null; user?: ReactNode; permissions?: readonly string[]; children: ReactNode };

function Frame({ pathname, unit, user, permissions = [], children }: FrameProps) {
  const whiteSurface = pathname.startsWith('/settings/permissions');
  return (
    <div className={`law-app-shell${whiteSurface ? ' law-app-shell--white' : ''}`}>
      <a className="skip-link" href="#main-content">Pular para o conteúdo</a>
      <header className="app-topbar">
        <Link className="brand-lockup" href="/" aria-label="Fokus Law, início">
          <span className="brand-lockup__symbol" aria-hidden="true">F</span>
          <span><strong>fokus</strong><small>LAW</small></span>
        </Link>
        {unit && (
          <div className="unit-context" role="group" aria-label="Contexto da unidade">
            <span className="unit-context__label">UNIDADE ATIVA</span>
            <strong>{unit}</strong>
          </div>
        )}
        {user}
      </header>
      <div className="app-frame">
        <aside className="app-sidebar" aria-label="Área de navegação">
          <p className="app-navigation__caption">ESPAÇO DE TRABALHO</p>
          <nav aria-label="Navegação principal"><NavigationLinks pathname={pathname} permissions={permissions} /></nav>
          <div className="app-sidebar__footer">
            <span className="environment-indicator" aria-hidden="true" />
            <span>Ambiente piloto<small>Instância isolada</small></span>
          </div>
        </aside>
        <main id="main-content" className="app-main" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  // The farewell page must not ask for a session, or it would send the user straight back to the login.
  if (pathname === SIGNED_OUT_PATH) return <Frame pathname={pathname} unit={null}>{children}</Frame>;
  return <SessionShell pathname={pathname}>{children}</SessionShell>;
}
