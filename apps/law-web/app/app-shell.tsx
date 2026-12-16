'use client';

import { useQuery } from '@tanstack/react-query';
import { unitSummaryQuery } from '../lib/law-query';
import { HintLayer, tipProps } from './hint-layer';
import { MotionProvider } from './motion-provider';
import { LawQueryProvider } from './query-provider';
import { isLawAuthorizationView, isLawSessionView } from '../lib/payload-guards';
import { Button, ConfirmProvider, LoadingState, StateCard, ToastProvider } from '@fokus/ui';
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
import { isCurrentLink, lockedModules, moduleForPath, moduleHome, visibleModules, type LawModule, type LegacyOptions, type ModuleId, type ModuleLink, type PlanAvailability } from './modules';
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

function ModuleLinks({ links, pathname, onNavigate }: { links: readonly ModuleLink[]; pathname: string; onNavigate?: () => void }) {
  return (
    <ul className="module-panel__list">
      {links.map((link) => {
        const current = isCurrentLink(pathname, link);
        return (
          <li key={link.href}>
            <Link className={`module-panel__link${current ? ' is-active' : ''}`} href={link.href} aria-current={current ? 'page' : undefined} onClick={onNavigate}>
              {link.label}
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

/** Painel do módulo: título, itens de operação, separador, configuração e a ação principal. */
function ModulePanel({ module, pathname, onNavigate }: { module: LawModule; pathname: string; onNavigate?: () => void }) {
  // O nome do módulo é rótulo da navegação, não título da página: fica fora da hierarquia de títulos.
  return (
    <div className="module-panel__body">
      <p className="module-panel__title">{module.name}</p>
      {module.items.length > 0 && !module.legacyOnly && <ModuleLinks links={module.items} pathname={pathname} onNavigate={onNavigate} />}
      {module.legacyOnly && groupLinks(module.items).map(([group, links], index) => (
        <div key={group} className="module-panel__group">
          <p className={`module-panel__caption${index === 0 ? ' module-panel__caption--first' : ''}`}>{group}</p>
          <ModuleLinks links={links} pathname={pathname} onNavigate={onNavigate} />
        </div>
      ))}
      {module.settings.length > 0 && (
        <>
          <p className="module-panel__caption">Configuração</p>
          <ModuleLinks links={module.settings} pathname={pathname} onNavigate={onNavigate} />
        </>
      )}
      {module.action && <Link className="module-panel__action" href={module.action.href} onClick={onNavigate}>+ {module.action.label}</Link>}
    </div>
  );
}

/** Tipo de transição das navegações do trilho: só elas animam o conteúdo principal (motion.css, `.law-module`). */
const MODULE_SWITCH = ['module-switch'];

/** Trilho de módulos (círculos) e painel do módulo atual, no visual C1 "roxo Law". */
function ModuleNavigation({ pathname, permissions, locks }: { pathname: string; permissions: readonly string[]; locks: ReadonlyMap<ModuleId, string> }) {
  const modules = visibleModules(permissions, LEGACY, locks);
  const open = modules.filter((module) => !module.locked);
  const routeModule = moduleForPath(pathname);
  const active = open.find((module) => module.id === routeModule) ?? open.find((module) => !module.footer) ?? open[0];
  const circle = (module: LawModule) => {
    const current = module.id === active?.id;
    if (module.locked) {
      // Fora do plano da unidade: esmaecido, sem abrir, com o aviso ao passar o mouse ou receber foco (REI-726).
      return (
        <li key={module.id}>
          <button type="button" className="module-rail__module module-rail__module--locked" style={{ background: module.color }} aria-disabled="true"
            aria-label={`${module.name}, indisponível no plano da unidade`} {...tipProps(module.locked)}>
            <span aria-hidden="true">{module.mark}</span>
            <span className="module-rail__info" aria-hidden="true">i</span>
          </button>
        </li>
      );
    }
    return (
      <li key={module.id}>
        <Link className={`module-rail__module${module.id === 'inicio' ? ' module-rail__module--home' : ''}${current ? ' is-active' : ''}`} href={moduleHome(module)} style={module.id === 'inicio' ? undefined : { background: module.color }}
          transitionTypes={MODULE_SWITCH}
          aria-label={module.name} aria-current={current && routeModule === module.id ? 'true' : undefined} {...tipProps(module.name)}>
          {module.id === 'inicio' ? <HouseIcon /> : <span aria-hidden="true">{module.mark}</span>}
        </Link>
      </li>
    );
  };
  return (
    <>
      <nav className="module-rail" aria-label="Módulos">
        <Link className="module-rail__brand" href="/" aria-label="Fokus Law, início"><img src="/fokus-cloud-logo.png" alt="" width={38} height={38} /></Link>
        <ul className="module-rail__list">{modules.filter((module) => !module.footer).map(circle)}</ul>
        <ul className="module-rail__list module-rail__list--footer">{modules.filter((module) => module.footer).map(circle)}</ul>
      </nav>
      {active && (
        <nav className="module-panel" aria-label="Navegação principal">
          <ModulePanel module={active} pathname={pathname} />
        </nav>
      )}
    </>
  );
}

/** Navegação móvel: todos os módulos em sequência, cada um com o seu painel. */
function MobileNavigation({ pathname, permissions, locks, onNavigate }: { pathname: string; permissions: readonly string[]; locks: ReadonlyMap<ModuleId, string>; onNavigate: () => void }) {
  return (
    <div className="module-mobile">
      {visibleModules(permissions, LEGACY, locks).map((module) => (
        <section key={module.id} className={`module-mobile__section${module.locked ? ' module-mobile__section--locked' : ''}`}>
          {module.locked
            ? <><h2 className="module-panel__title">{module.name}</h2><p className="module-mobile__locked">{module.locked}</p></>
            : <ModulePanel module={module} pathname={pathname} onNavigate={onNavigate} />}
        </section>
      ))}
    </div>
  );
}

function SessionNotice({ state, onRetry }: { state: Exclude<SessionState, { status: 'ready' }>; onRetry: () => void }) {
  if (state.status === 'loading') {
    return <LoadingState variant="page" label="Carregando sua sessão…" className="route-skeleton" />;
  }
  if (state.status === 'signed-out') {
    return (
      <StateCard tone="alert" title="Entre para continuar">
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

function SessionShell({ pathname, initialSession, children }: { pathname: string; initialSession: LawSessionContextValue | null; children: ReactNode }) {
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
      user={ready && (
        <div className="app-topbar__user" role="group" aria-label="Sua sessão">
          {/* Central de avisos (REI-840): no shell, independente de módulo, e junto do perfil para não se separar dele
              quando a barra quebra em telas estreitas. A sessão de suporte não tem avisos próprios. */}
          {!ready.session.support && <NoticeBell />}
          <ProfileSwitcher authorization={ready.authorization} onLogout={logout} leaving={leaving}>
            <span className="app-topbar__avatar" aria-hidden="true">{ready.session.displayName ? initials(ready.session.displayName) : '?'}</span>
            <span className="app-topbar__identity"><strong>{userName}</strong><small>{identifier ? `${role} · ${identifier}` : role}</small></span>
          </ProfileSwitcher>
        </div>
      )}
    >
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

type FrameProps = { pathname: string; unit: string | null; user?: ReactNode; permissions?: readonly string[]; children: ReactNode };

function Frame({ pathname, unit, user, permissions = [], children }: FrameProps) {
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
          <ModuleNavigation pathname={pathname} permissions={permissions} locks={locks} />
        </aside>
        <div className="app-column">
          <header className="app-topbar">
            <button type="button" className="app-menu-button" aria-label="Abrir menu de navegação" aria-haspopup="dialog" aria-controls="mobile-navigation" aria-expanded={menuOpen} onClick={() => { if (!mobileMenu.current) return; mobileMenu.current.dataset.embedded = shell.current?.dataset.legacyHost ?? 'false'; mobileMenu.current.showModal(); setMenuOpen(true); }}>Menu</button>
            <Link className="brand-lockup" href="/">
              <span className="brand-lockup__symbol" aria-hidden="true">F</span>
              <span><strong>fokus</strong><small>LAW</small></span>
              <span className="visually-hidden">, início</span>
            </Link>
            {unit && (
              <div className="unit-context" role="group" aria-label="Contexto da unidade">
                {logo && <img className="unit-context__logo" src={logo} alt="" width={28} height={28} referrerPolicy="no-referrer" />}
                <span className="unit-context__label">UNIDADE ATIVA</span>
                <strong>{brand?.publicName || unit}</strong>
              </div>
            )}
            {permissions.length > 0 && <CommandPalette modules={paletteModules} permissions={permissions} />}
            {user}
          </header>
          <main id="main-content" className="app-main" tabIndex={-1}>
            {/* Só a troca de módulo pelo trilho anima o conteúdo; as demais navegações e atualizações trocam na hora. */}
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
      <dialog id="mobile-navigation" className="app-mobile-menu" ref={mobileMenu} onClose={() => setMenuOpen(false)} aria-labelledby="mobile-navigation-title">
        <div className="app-mobile-menu__heading"><strong id="mobile-navigation-title">Navegação</strong><button type="button" autoFocus onClick={() => mobileMenu.current?.close()}>Fechar</button></div>
        <nav aria-label="Navegação móvel"><MobileNavigation pathname={pathname} permissions={permissions} locks={locks} onNavigate={() => mobileMenu.current?.close()} /></nav>
      </dialog>
    </div>
  );
}

/** Casa do Início, em linha de 1,5 px (desenho próprio do trilho, fora do conjunto de ícones). */
function HouseIcon() {
  return (
    <svg className="module-rail__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M2.5 11.5 12 3l9.5 8.5" /><path d="M4.5 10v10.5h15V10" /><path d="M9.5 20.5v-6a2.5 2.5 0 0 1 5 0v6" />
    </svg>
  );
}

export function AppShell({ children, initialSession = null }: { children: ReactNode; initialSession?: LawSessionContextValue | null }) {
  const pathname = usePathname();
  // The farewell page must not ask for a session, or it would send the user straight back to the login.
  const shell = pathname === SIGNED_OUT_PATH || pathname === SUPPORT_PATH
    ? <Frame pathname={pathname} unit={null}>{children}</Frame>
    : <SessionShell pathname={pathname} initialSession={initialSession}>{children}</SessionShell>;
  return <LawQueryProvider><MotionProvider><ToastProvider><ConfirmProvider>{shell}</ConfirmProvider></ToastProvider></MotionProvider></LawQueryProvider>;
}
