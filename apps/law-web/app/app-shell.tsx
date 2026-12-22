'use client';

import { useQuery } from '@tanstack/react-query';
import { unitSummaryQuery } from '../lib/law-query';
import { FokusSymbol } from './fokus-symbol';
import type { SavedTheme } from './theme/theme';
import { ThemeSync } from './theme/theme-sync';
import { useTheme } from './theme/use-theme';
import { Breadcrumb, CourtToday, HelpButton, ThemeToggle } from './topbar';
import { HintLayer } from './hint-layer';
import { MotionProvider } from './motion-provider';
import { LawQueryProvider } from './query-provider';
import { isLawAuthorizationView, isLawSessionView } from '../lib/payload-guards';
import { Button, ConfirmProvider, Icon, LoadingState, StateCard, ToastProvider } from '@fokus/ui';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, ViewTransition, type ReactNode } from 'react';
import { preloadGsap } from './gsap/load';
import {
  clearLoginRedirectMark,
  LawApiError,
  lawGet,
  lawSend,
  roleNames,
  type LawAuthorizationView,
  type LawSessionView,
} from '../lib/law-api';
import { activeProfileLabel, ProfileSwitcher, ProfileSwitchNotice, releaseActiveProfile } from './profile-switcher';
import { NoticeBell } from './notice-bell';
import { LawSessionContext, type LawSessionContextValue } from './session-context';
import { lockedModules, visibleModules, type LegacyOptions, type ModuleId, type PlanAvailability } from './modules';
import { MODULE_SWITCH } from './navigation/nav-item';
import { NavPanel } from './navigation/nav-panel';
import { initials, type NavIdentity } from './navigation/nav-user-card';
import { legacyOrigin } from './legacy';
import { LegacyToastBridge } from './legado/legacy-toast-bridge';
import { CommandPalette } from './command-palette';
import { applyCourtTimeZone, formatCourtClock } from '../lib/dates';

const LEGACY: LegacyOptions = { enabled: legacyOrigin !== null };

const SIGNED_OUT_PATH = '/signed-out';
// Entrada de suporte (ADR-0003): a página existe antes de haver sessão.
const SUPPORT_PATH = '/auth/support';

type SessionState =
  | { status: 'loading' }
  | { status: 'ready'; value: LawSessionContextValue }
  | { status: 'signed-out' }
  | { status: 'unconfigured' }
  | { status: 'unavailable' };

const SESSION_KEY = ['law-session'] as const;

async function loadSession(): Promise<LawSessionContextValue> {
  const session = await lawGet<LawSessionView>('/auth/session', isLawSessionView);
  const authorization = await lawGet<LawAuthorizationView>('/auth/authorization', isLawAuthorizationView).catch((error: unknown) => {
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

function SessionNotice({ state, onRetry }: { state: Exclude<SessionState, { status: 'ready' }>; onRetry: () => void }) {
  if (state.status === 'loading') {
    return <LoadingState variant="page" label="Carregando sua sessão…" className="route-skeleton" />;
  }
  if (state.status === 'signed-out') {
    return (
      <StateCard tone="alert" title="Entre para continuar">
        <FokusSymbol height={64} alt="Fokus" />
        <p>Sua sessão não foi reconhecida. Entre pelo Fokus Cloud; depois do login você volta para cá.</p>
        <a className="fs-btn fs-btn-primary" href="/auth/login" target="_top">Entrar</a>
      </StateCard>
    );
  }
  if (state.status === 'unconfigured') {
    return <StateCard tone="alert" title="Serviço não configurado"><p>O endereço da API do Fokus Law não foi definido nesta instalação.</p></StateCard>;
  }
  return (
    <StateCard tone="alert" title="Não foi possível carregar sua sessão">
      <p>O serviço do Fokus Law não respondeu. Nenhuma informação foi alterada.</p>
      <Button appearance="primary" onClick={onRetry}>Tentar novamente</Button>
    </StateCard>
  );
}

function SessionShell({ pathname, initialSession, initialTheme, initialRail, children }: { pathname: string; initialRail: boolean; initialSession: LawSessionContextValue | null; initialTheme: SavedTheme | null; children: ReactNode }) {
  // Com a sessão lida no servidor, a página já nasce pronta; sem ela, o navegador lê como antes.
  // Lida uma vez por página: trocar de perfil ou sair recarrega a página inteira. Sem repetição automática: um 401
  // leva ao login, e a falha do serviço mostra o botão de tentar de novo.
  const session = useQuery({
    queryKey: SESSION_KEY, queryFn: loadSession, initialData: initialSession ?? undefined,
    staleTime: Infinity, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const state: SessionState = session.isSuccess ? { status: 'ready', value: session.data }
    : session.isError && !session.isFetching ? stateFor(session.error) : { status: 'loading' };
  const [logoutFailed, setLogoutFailed] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => { if (session.isSuccess) clearLoginRedirectMark(); }, [session.isSuccess]);

  const { refetch } = session;
  const retry = useCallback(() => { void refetch(); }, [refetch]);

  async function logout() {
    setLeaving(true);
    setLogoutFailed(false);
    try {
      await releaseActiveProfile(state.status === 'ready' ? state.value.authorization : null);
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
  // REI-830: o fuso da unidade vale antes das telas renderizarem, para os cortes de dia e as datas já saírem nele.
  // É idempotente (só guarda o fuso em lib/dates.ts) e não faz nada no servidor.
  if (ready) applyCourtTimeZone(ready.session.unitTimeZone);
  const userName = ready?.session.displayName ?? 'Sem nome cadastrado';
  const manyProfiles = (ready?.authorization?.availableProfiles?.length ?? 0) > 1;
  const role = !ready?.authorization ? 'Sem perfil na unidade'
    : manyProfiles ? activeProfileLabel(ready.authorization) : roleNames[ready.authorization.role];
  const identifier = ready?.session.userIdentifier;

  return (
    <Frame
      pathname={pathname}
      initialRail={initialRail}
      permissions={ready?.authorization?.moduleEnabled ? ready.authorization.permissions : []}
      unit={ready ? ready.session.unitName ?? 'Unidade sem nome cadastrado' : null}
      identity={ready ? {
        name: userName, role, unit: ready.session.unitName ?? 'Unidade sem nome cadastrado',
        authorization: ready.authorization, logout, leaving,
      } : undefined}
      user={ready && (
        <div className="app-topbar__user">
          {/* Central de avisos (REI-840): no shell, independente de módulo, e junto do perfil para não se separar dele
              quando a barra quebra em telas estreitas. A sessão de suporte não tem avisos próprios. */}
          <ThemeToggle />
          {!ready.session.support && <NoticeBell />}
          <HelpButton />
          <div className="app-topbar__account" role="group" aria-label="Sua sessão">
            <ProfileSwitcher authorization={ready.authorization} onLogout={logout} leaving={leaving}>
              <span className="app-topbar__avatar" aria-hidden="true">{ready.session.displayName ? initials(ready.session.displayName) : '?'}</span>
              <span className="app-topbar__identity"><strong>{userName}</strong><small>{identifier ? `${role} · ${identifier}` : role}</small></span>
            </ProfileSwitcher>
          </div>
        </div>
      )}
    >
      {/* O suporte não tem conta na unidade: o tema dele fica só no aparelho. */}
      {ready?.authorization && !ready.session.support && <ThemeSync initial={initialTheme} />}
      {manyProfiles && <ProfileSwitchNotice />}
      {ready?.session.support && (
        <div className="support-banner" role="status">
          {/* O servidor desenha no fuso padrão e o navegador no da unidade: o horário pode diferir só na hidratação. */}
          <span suppressHydrationWarning>
            <strong>Sessão de suporte da plataforma</strong>
            {' '}· chamado {ready.session.support.ticket} · expira às {formatCourtClock(ready.session.support.expiresAt)}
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

/** Lê da API a disponibilidade dos módulos no plano da unidade; qualquer falha deixa o menu sem bloqueios. */
type UnitBrand = { logoUrl?: string | null; publicName?: string | null };

/** Marca da unidade (REI-836): o logotipo vem do Cloud no resumo da unidade; sem ele, fica só o nome. */
export function useUnitBrand(enabled: boolean): UnitBrand | null {
  const summary = useQuery({ ...unitSummaryQuery<{ unit?: UnitBrand }>(), enabled });
  return enabled ? summary.data?.unit ?? null : null;
}

/** Só https vira imagem: a API já recusa outro esquema, e esta checagem evita depender disso. */
const safeLogo = (value: string | null | undefined) => {
  try { return value && new URL(value).protocol === 'https:' ? value : null; } catch { return null; }
};

// Só o tema escuro tem fumaça, partículas e brilho em volta do menu; no claro nem o código é baixado (REI-881).
const NavScene = dynamic(() => import('./navigation/nav-scene').then((scene) => scene.NavScene), { ssr: false });

export function useModuleLocks(enabled: boolean): ReadonlyMap<ModuleId, string> {
  // Sem dados do Cloud (falha na leitura), nada é esmaecido. Unidade e Assinatura atualizam este cache ao reler.
  const summary = useQuery({ ...unitSummaryQuery<{ availability?: PlanAvailability }>(), enabled });
  return lockedModules(enabled ? summary.data?.availability ?? null : null);
}

type FrameProps = { pathname: string; initialRail?: boolean; unit: string | null; user?: ReactNode; identity?: NavIdentity; permissions?: readonly string[]; children: ReactNode };

function Frame({ pathname, initialRail, unit, user, identity, permissions = [], children }: FrameProps) {
  const whiteSurface = pathname.startsWith('/sistema/usuarios') || pathname.startsWith('/sistema/perfis') || pathname.startsWith('/sistema/agenda');
  const dark = useTheme().resolved === 'dark';
  const mobileMenu = useRef<HTMLDialogElement>(null);
  const shell = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const locks = useModuleLocks(permissions.length > 0);
  const brand = useUnitBrand(permissions.length > 0);
  const logo = safeLogo(brand?.logoUrl);
  const modules = visibleModules(permissions, LEGACY, locks);
  // O GSAP chega em paralelo com os dados: quando os painéis montam, ele já está pronto para os títulos e gráficos.
  useEffect(() => { void preloadGsap(); }, []);
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 768px)');
    const closeOnDesktop = () => { if (desktop.matches) mobileMenu.current?.close(); };
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, []);
  useEffect(() => {
    // Referrer is used only to adjust layout, never to grant access. When a host suppresses
    // referrer, reserve room conservatively; other identifiable iframe hosts are unaffected.
    // The host is the site configured in NEXT_PUBLIC_LAW_LEGACY_SITE_ORIGIN (DEV, staging or production), never a fixed name.
    let origin = '';
    try { origin = new URL(document.referrer).origin; } catch { /* no referrer */ }
    const legacyHost = window.self !== window.top && (!origin || origin === legacyOrigin);
    if (shell.current) shell.current.dataset.legacyHost = String(legacyHost);
  }, []);
  return (
    <div ref={shell} className={`law-app-shell${whiteSurface ? ' law-app-shell--white' : ''}`}>
      <a className="skip-link" href="#main-content">Pular para o conteúdo</a>
      {dark && <NavScene />}
      <div className="app-frame">
        <aside className="app-sidebar" aria-label="Área de navegação">
          <NavPanel pathname={pathname} modules={modules} identity={identity} initialRail={initialRail} />
        </aside>
        <div className="app-column">
          <header className="app-topbar">
            <button type="button" className="app-menu-button" aria-label="Abrir menu de navegação" aria-haspopup="dialog" aria-controls="mobile-navigation" aria-expanded={menuOpen} onClick={() => { if (!mobileMenu.current) return; mobileMenu.current.dataset.embedded = shell.current?.dataset.legacyHost ?? 'false'; mobileMenu.current.showModal(); setMenuOpen(true); }}>Menu</button>
            <Link className="brand-lockup" href="/" aria-label="Fokus Law, início">
              <FokusSymbol height={34} />
              <span>FOKUS LAW</span>
            </Link>
            {unit && (
              <div className="unit-context" role="group" aria-label="Contexto da unidade">
                {logo && <img className="unit-context__logo" src={logo} alt="" width={28} height={28} referrerPolicy="no-referrer" />}
                <strong>{brand?.publicName || unit}</strong>
                <Breadcrumb pathname={pathname} modules={modules} />
              </div>
            )}
            {permissions.length > 0 && <search className="topbar-search" aria-label="Busca geral"><CommandPalette modules={modules} permissions={permissions} /></search>}
            {unit && <CourtToday />}
            {user}
          </header>
          <main id="main-content" className="app-main" tabIndex={-1}>
            {/* Só a troca de módulo pelo menu anima o conteúdo; as demais navegações e atualizações trocam na hora. */}
            <ViewTransition update={{ [MODULE_SWITCH[0]]: 'law-module', default: 'none' }} default="none">
              <div className="app-main__view">{children}</div>
            </ViewTransition>
          </main>
          <footer className="app-footer">
            <span className="environment-indicator" aria-hidden="true" />
            <span>Ambiente piloto · Instância isolada</span>
            <span className="app-footer__credits">
              <a href="https://lucide.dev" target="_blank" rel="noopener noreferrer">Ícones Lucide</a>
              {' · '}
              <a href="https://lucide.dev/license" target="_blank" rel="noopener noreferrer">ISC</a>
            </span>
          </footer>
        </div>
        <HintLayer />
        <LegacyToastBridge />
      </div>
      <dialog id="mobile-navigation" className="app-mobile-menu" ref={mobileMenu} closedby="any" onClose={() => setMenuOpen(false)} aria-label="Navegação">
        <button className="app-mobile-menu__close" type="button" aria-label="Fechar" autoFocus onClick={() => mobileMenu.current?.close()}>
          <Icon name="x" size={20} />
        </button>
        {menuOpen && <NavPanel pathname={pathname} modules={modules} identity={identity} onNavigate={() => mobileMenu.current?.close()} />}
      </dialog>
    </div>
  );
}

export function AppShell({ children, initialSession = null, initialTheme = null, initialRail = false }: { children: ReactNode; initialRail?: boolean; initialSession?: LawSessionContextValue | null; initialTheme?: SavedTheme | null }) {
  const pathname = usePathname();
  // The farewell page must not ask for a session, or it would send the user straight back to the login.
  const shell = pathname === SIGNED_OUT_PATH || pathname === SUPPORT_PATH
    ? <Frame pathname={pathname} unit={null}>{children}</Frame>
    : <SessionShell pathname={pathname} initialSession={initialSession} initialTheme={initialTheme} initialRail={initialRail}>{children}</SessionShell>;
  return <LawQueryProvider><MotionProvider><ToastProvider><ConfirmProvider>{shell}</ConfirmProvider></ToastProvider></MotionProvider></LawQueryProvider>;
}
