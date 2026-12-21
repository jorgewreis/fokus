'use client';

import { useQuery } from '@tanstack/react-query';
import { unitSummaryQuery } from '../lib/law-query';
import { FokusSymbol } from './fokus-symbol';
import type { SavedTheme } from './theme/theme';
import { ThemeSync } from './theme/theme-sync';
import { Breadcrumb, CourtToday, HelpButton, ThemeToggle } from './topbar';
import { HintLayer, tipProps } from './hint-layer';
import { MotionProvider } from './motion-provider';
import { LawQueryProvider } from './query-provider';
import { isLawAuthorizationView, isLawSessionView } from '../lib/payload-guards';
import { Button, ConfirmProvider, Icon, LoadingState, StateCard, ToastProvider, type IconName } from '@fokus/ui';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useId, useRef, useState, ViewTransition, type ReactNode } from 'react';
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
import { isCurrentLink, lockedModules, moduleForPath, visibleModules, type LawModule, type LegacyOptions, type ModuleId, type ModuleLink, type PlanAvailability } from './modules';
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

function initials(name: string): string {
  const parts = name.split(' ').filter(Boolean);
  return [parts[0], parts.length > 1 ? parts.at(-1) : undefined]
    .map((part) => part?.[0] ?? '')
    .join('')
    .toUpperCase();
}

function ModuleLinks({ links, pathname, onNavigate, transitionModule }: { links: readonly ModuleLink[]; pathname: string; onNavigate?: () => void; transitionModule?: boolean }) {
  return (
    <ul className="module-panel__list">
      {links.map((link) => {
        const current = isCurrentLink(pathname, link);
        const icon = LINK_ICONS[link.href];
        return (
          <li key={link.href}>
            <Link className={`module-panel__link${current ? ' is-active' : ''}`} href={link.href} aria-current={current ? 'page' : undefined} onClick={onNavigate} transitionTypes={transitionModule ? MODULE_SWITCH : undefined}>
              {icon && <Icon name={icon} size={19} />}
              <span>{link.label}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Agrupa as telas do site antigo pelas seções do menu de lá, na ordem em que aparecem. */
function groupLinks(links: readonly ModuleLink[]): [string, ModuleLink[]][] {
  const groups = new Map<string, ModuleLink[]>();
  for (const link of links) {
    const key = link.group ?? '';
    groups.set(key, [...(groups.get(key) ?? []), link]);
  }
  return [...groups];
}

/** Itens de operação, configuração e ação principal do módulo. */
function ModulePanel({ module, pathname, onNavigate, transitionModule = false }: { module: LawModule; pathname: string; onNavigate?: () => void; transitionModule?: boolean }) {
  return (
    <>
      <div className="law-navigation__children">
        {module.items.length > 0 && !module.legacyOnly && <ModuleLinks links={module.items} pathname={pathname} onNavigate={onNavigate} transitionModule={transitionModule} />}
        {module.legacyOnly && groupLinks(module.items).map(([group, links], index) => (
          <div key={group} className="module-panel__group">
            <p className={`module-panel__caption${index === 0 ? ' module-panel__caption--first' : ''}`}>{group}</p>
            <ModuleLinks links={links} pathname={pathname} onNavigate={onNavigate} transitionModule={transitionModule} />
          </div>
        ))}
        {module.settings.length > 0 && (
          <>
            <p className="module-panel__caption">Configuração</p>
            <ModuleLinks links={module.settings} pathname={pathname} onNavigate={onNavigate} transitionModule={transitionModule} />
          </>
        )}
      </div>
      {module.action && <Link className="module-panel__action" href={module.action.href} onClick={onNavigate} transitionTypes={transitionModule ? MODULE_SWITCH : undefined}>+ {module.action.label}</Link>}
    </>
  );
}

/** A navegação entre módulos anima o conteúdo principal (motion.css, `.law-module`). */
const MODULE_SWITCH = ['module-switch'];
const MODULE_ICONS: Readonly<Partial<Record<string, IconName>>> = { expedicoes: 'archive', processos: 'folder', pessoas: 'users', sistema: 'settings', antigo: 'history' };
const LINK_ICONS: Readonly<Partial<Record<string, IconName>>> = {
  '/': 'layout-grid', '/processos': 'layout-grid', '/processos/acervo': 'layers',
  '/expedicoes': 'layout-grid', '/pessoas': 'layout-grid',
};

type MenuIdentity = {
  name: string; role: string; unit: string;
  authorization: LawAuthorizationView | null; logout: () => void; leaving: boolean;
};

/** Menu expansível: os destinos e as permissões continuam no catálogo de módulos. */
function ModuleNavigation({ pathname, permissions, locks, identity, onNavigate }: {
  pathname: string; permissions: readonly string[]; locks: ReadonlyMap<ModuleId, string>; identity?: MenuIdentity; onNavigate?: () => void;
}) {
  const modules = visibleModules(permissions, LEGACY, locks);
  const routeModule = moduleForPath(pathname);
  const [expanded, setExpanded] = useState<ModuleId | null>(routeModule);
  const id = useId();
  return (
    <nav className="law-navigation" aria-label={onNavigate ? 'Navegação móvel' : 'Navegação principal'}>
      <div className="law-navigation__brand">
        <FokusSymbol height={53} />
        <div>
          <Link href="/" aria-label="Fokus Law, início" onClick={onNavigate}>FOKUS LAW</Link>
          <small>Gestão Jurídica • SaaS Penal</small>
        </div>
      </div>
      <div className="law-navigation__scroll">
        {modules.map((module) => {
          const active = module.id === routeModule;
          const open = module.id === expanded && !module.locked;
          const panelId = `${id}-${module.id}`;
          const icon = MODULE_ICONS[module.id];
          const hint = onNavigate ? { 'aria-description': module.locked } : tipProps(module.locked);
          return (
            <section className="law-navigation__section" key={module.id}>
              <button type="button" className={`law-navigation__module${active ? ' is-active' : ''}`} aria-expanded={open} aria-controls={panelId}
                aria-current={active ? 'true' : undefined} aria-disabled={module.locked ? true : undefined}
                onClick={() => { if (!module.locked) setExpanded(open ? null : module.id); }} {...hint}>
                <span className="law-navigation__mark" aria-hidden="true">{module.id === 'inicio' ? <HouseIcon /> : icon ? <Icon name={icon} size={22} /> : module.mark}</span>
                <span>{module.shortName ?? module.name}</span>
                <Icon className="law-navigation__chevron" name={module.locked ? 'lock' : 'chevron-down'} size={17} />
              </button>
              <div id={panelId} hidden={!open}>
                {open && <ModulePanel module={module} pathname={pathname} transitionModule={!active} onNavigate={onNavigate} />}
              </div>
              {onNavigate && module.locked && <p className="law-navigation__locked">{module.locked}</p>}
            </section>
          );
        })}
      </div>
      {identity && (
        <div className="law-navigation__profile" role="group" aria-label="Sua sessão">
          <ProfileSwitcher authorization={identity.authorization} onLogout={identity.logout} leaving={identity.leaving} onNavigate={onNavigate}>
            <span className="law-navigation__avatar" aria-hidden="true">{initials(identity.name)}</span>
            <span className="law-navigation__identity">
              <strong>{identity.name}</strong><small>{identity.role}</small><small>{identity.unit}</small>
            </span>
          </ProfileSwitcher>
        </div>
      )}
    </nav>
  );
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

function SessionShell({ pathname, initialSession, initialTheme, children }: { pathname: string; initialSession: LawSessionContextValue | null; initialTheme: SavedTheme | null; children: ReactNode }) {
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

export function useModuleLocks(enabled: boolean): ReadonlyMap<ModuleId, string> {
  // Sem dados do Cloud (falha na leitura), nada é esmaecido. Unidade e Assinatura atualizam este cache ao reler.
  const summary = useQuery({ ...unitSummaryQuery<{ availability?: PlanAvailability }>(), enabled });
  return lockedModules(enabled ? summary.data?.availability ?? null : null);
}

type FrameProps = { pathname: string; unit: string | null; user?: ReactNode; identity?: MenuIdentity; permissions?: readonly string[]; children: ReactNode };

function Frame({ pathname, unit, user, identity, permissions = [], children }: FrameProps) {
  const whiteSurface = pathname.startsWith('/sistema/usuarios') || pathname.startsWith('/sistema/perfis') || pathname.startsWith('/sistema/agenda');
  const mobileMenu = useRef<HTMLDialogElement>(null);
  const shell = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const locks = useModuleLocks(permissions.length > 0);
  const brand = useUnitBrand(permissions.length > 0);
  const logo = safeLogo(brand?.logoUrl);
  const paletteModules = visibleModules(permissions, LEGACY, locks);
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
      <div className="app-frame">
        <aside className="app-sidebar" aria-label="Área de navegação">
          <ModuleNavigation key={moduleForPath(pathname) ?? 'inicio'} pathname={pathname} permissions={permissions} locks={locks} identity={identity} />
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
                <Breadcrumb pathname={pathname} modules={paletteModules} />
              </div>
            )}
            {permissions.length > 0 && <search className="topbar-search" aria-label="Busca geral"><CommandPalette modules={paletteModules} permissions={permissions} /></search>}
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
        {menuOpen && <ModuleNavigation key={moduleForPath(pathname) ?? 'inicio'} pathname={pathname} permissions={permissions} locks={locks} identity={identity} onNavigate={() => mobileMenu.current?.close()} />}
      </dialog>
    </div>
  );
}

/** Casa do Início, em linha de 1,5 px (desenho próprio do trilho, fora do conjunto de ícones). */
function HouseIcon() {
  return (
    <svg className="law-navigation__home" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M2.5 11.5 12 3l9.5 8.5" /><path d="M4.5 10v10.5h15V10" /><path d="M9.5 20.5v-6a2.5 2.5 0 0 1 5 0v6" />
    </svg>
  );
}

export function AppShell({ children, initialSession = null, initialTheme = null }: { children: ReactNode; initialSession?: LawSessionContextValue | null; initialTheme?: SavedTheme | null }) {
  const pathname = usePathname();
  // The farewell page must not ask for a session, or it would send the user straight back to the login.
  const shell = pathname === SIGNED_OUT_PATH || pathname === SUPPORT_PATH
    ? <Frame pathname={pathname} unit={null}>{children}</Frame>
    : <SessionShell pathname={pathname} initialSession={initialSession} initialTheme={initialTheme}>{children}</SessionShell>;
  return <LawQueryProvider><MotionProvider><ToastProvider><ConfirmProvider>{shell}</ConfirmProvider></ToastProvider></MotionProvider></LawQueryProvider>;
}
