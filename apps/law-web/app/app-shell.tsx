'use client';

import { StreamIcon } from './stream-icon';
import Button from '@atlaskit/button/default/button';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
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
// Entrada de suporte (ADR-0003): a página existe antes de haver sessão.
const SUPPORT_PATH = '/auth/support';

type NavigationItem = { href: string; label: string; permission?: string; group: 'Operação' | 'Configuração' };

const navigation: readonly NavigationItem[] = [
  { group: 'Operação', href: '/central', label: 'Central', permission: 'work.read' },
  { group: 'Operação', href: '/tasks', label: 'Gestão de Expedições', permission: 'work.read' },
  { group: 'Operação', href: '/processes', label: 'Processos', permission: 'process.read' },
  { group: 'Operação', href: '/analytics', label: 'Central analítica', permission: 'work.read' },
  { group: 'Configuração', href: '/spaces', label: 'Espaços e etapas', permission: 'work.catalog.manage' },
  { group: 'Configuração', href: '/templates', label: 'Modelos de expedição', permission: 'work.catalog.manage' },
  { group: 'Configuração', href: '/rules', label: 'Regras de alocação', permission: 'work.catalog.manage' },
  { group: 'Configuração', href: '/hierarchy', label: 'Hierarquia de tipos', permission: 'work.catalog.manage' },
  { group: 'Configuração', href: '/settings/expedition-options', label: 'Origem e determinação', permission: 'work.catalog.manage' },
  { group: 'Configuração', href: '/settings/permissions', label: 'Pessoas e permissões' },
  { group: 'Configuração', href: '/audit', label: 'Auditoria', permission: 'audit.read' },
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

function isCurrent(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavigationLinks({ pathname, permissions, onNavigate }: { pathname: string; permissions: readonly string[]; onNavigate?: () => void }) {
  const allowed = navigation.filter((item) => !item.permission || permissions.includes(item.permission));
  return (
    <div className="app-navigation__groups">
      {(['Operação', 'Configuração'] as const).map((group) => {
        const entries = allowed.filter((item) => item.group === group);
        if (!entries.length) return null;
        return (
          <details className="app-navigation__group" key={group} open>
            <summary>{group}<StreamIcon name="Arrow-Down-1--Streamline-Ultimate.png" size={10} className="chevron" /></summary>
            <ul className="app-navigation__list">
              {entries.map((item) => {
                const current = isCurrent(pathname, item.href);
                return (
                  <li key={item.href}>
                    <Link className={`app-navigation__link${current ? ' is-active' : ''}`} href={item.href} aria-current={current ? 'page' : undefined} onClick={onNavigate}>
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </details>
        );
      })}
    </div>
  );
}

function NavigationDock({ pathname, permissions }: { pathname: string; permissions: readonly string[] }) {
  const links = navigation.filter((item) => item.group === 'Operação' && (!item.permission || permissions.includes(item.permission)));
  // Na Central, a barra flutuante de atalhos foi removida: a navegação lateral já cobre esses destinos.
  if (!links.length || pathname === '/central') return null;
  return (
    <nav className="app-dock" aria-label="Atalhos de navegação">
      {links.map((item) => {
        const current = isCurrent(pathname, item.href);
        return <Link key={item.href} href={item.href} aria-label={`Atalho: ${item.label}`} aria-current={current ? 'page' : undefined} className={current ? 'is-active' : undefined}>{item.label}</Link>;
      })}
    </nav>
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
      {ready?.session.support && (
        <div className="support-banner" role="status">
          <span>
            <strong>Sessão de suporte da plataforma</strong>
            {' '}· chamado {ready.session.support.ticket} · expira às {new Date(ready.session.support.expiresAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
          </span>
          <Button appearance="primary" onClick={logout} isDisabled={leaving}>Sair do suporte</Button>
        </div>
      )}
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
  const mobileMenu = useRef<HTMLDialogElement>(null);
  const shell = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    // Referrer is used only to adjust layout, never to grant access. When a host suppresses
    // referrer, reserve room conservatively; other identifiable iframe hosts are unaffected.
    let origin = '';
    try { origin = new URL(document.referrer).origin; } catch { /* no referrer */ }
    const legacyHost = window.self !== window.top && (!origin || origin === 'https://dev.ios1vcrime.com.br');
    if (shell.current) shell.current.dataset.legacyHost = String(legacyHost);
  }, []);
  return (
    <div ref={shell} className={`law-app-shell${whiteSurface ? ' law-app-shell--white' : ''}`}>
      <a className="skip-link" href="#main-content">Pular para o conteúdo</a>
      <header className="app-topbar">
        <button type="button" className="app-menu-button" aria-label="Abrir menu de navegação" aria-haspopup="dialog" aria-controls="mobile-navigation" aria-expanded={menuOpen} onClick={() => { if (!mobileMenu.current) return; mobileMenu.current.dataset.embedded = shell.current?.dataset.legacyHost ?? 'false'; mobileMenu.current.showModal(); setMenuOpen(true); }}>Menu</button>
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
          <p className="app-sidebar__credits">
            <a href="https://www.streamlinehq.com" target="_blank" rel="noopener noreferrer">Icons by Streamline</a>
            {' · '}
            <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>
          </p>
        </aside>
        <main id="main-content" className="app-main" tabIndex={-1}>
          {children}
        </main>
      </div>
      <NavigationDock pathname={pathname} permissions={permissions} />
      <dialog id="mobile-navigation" className="app-mobile-menu" ref={mobileMenu} onClose={() => setMenuOpen(false)} aria-labelledby="mobile-navigation-title">
        <div className="app-mobile-menu__heading"><strong id="mobile-navigation-title">Navegação</strong><button type="button" autoFocus onClick={() => mobileMenu.current?.close()}>Fechar</button></div>
        <nav aria-label="Navegação móvel"><NavigationLinks pathname={pathname} permissions={permissions} onNavigate={() => mobileMenu.current?.close()} /></nav>
      </dialog>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  // The farewell page must not ask for a session, or it would send the user straight back to the login.
  if (pathname === SIGNED_OUT_PATH || pathname === SUPPORT_PATH) return <Frame pathname={pathname} unit={null}>{children}</Frame>;
  return <SessionShell pathname={pathname}>{children}</SessionShell>;
}
