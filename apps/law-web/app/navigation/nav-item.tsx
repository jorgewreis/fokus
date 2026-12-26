import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { AnimatePresence, useIsPresent, useReducedMotion } from 'motion/react';
import Link from 'next/link';
import * as m from 'motion/react-m';
import { Icon, type IconName } from '@fokus/ui';
import { tipProps } from '../hint-layer';
import { settleSpring } from '../motion-provider';
import type { DueBadge } from './due-badge';
import { NavBadge } from './nav-badge';
import { isCurrentLink, type LawModule, type ModuleLink } from '../modules';

/** A navegação entre módulos anima o conteúdo principal (motion.css, `.law-module`). */
export const MODULE_SWITCH = ['module-switch'];

const MODULE_ICONS: Readonly<Partial<Record<string, IconName>>> = {
  inicio: 'layout-grid', expedicoes: 'calendar-days', processos: 'folder-open', pessoas: 'users', sistema: 'settings', antigo: 'history',
};
const LINK_ICONS: Readonly<Partial<Record<string, IconName>>> = {
  '/processos': 'layout-grid', '/processos/acervo': 'layers',
  '/expedicoes': 'layout-grid', '/pessoas': 'layout-grid',
};

type Place = { pathname: string; onNavigate?: () => void; transitionModule?: boolean };

function ModuleLinks({ links, pathname, onNavigate, transitionModule }: Place & { links: readonly ModuleLink[] }) {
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
function ModulePanel({ module, ...place }: Place & { module: LawModule }) {
  return (
    <>
      <div className="law-navigation__children">
        {module.items.length > 0 && !module.legacyOnly && <ModuleLinks links={module.items} {...place} />}
        {module.legacyOnly && groupLinks(module.items).map(([group, links], index) => (
          <div key={group} className="module-panel__group">
            <p className={`module-panel__caption${index === 0 ? ' module-panel__caption--first' : ''}`}>{group}</p>
            <ModuleLinks links={links} {...place} />
          </div>
        ))}
        {module.settings.length > 0 && (
          <>
            <p className="module-panel__caption">Configuração</p>
            <ModuleLinks links={module.settings} {...place} />
          </>
        )}
      </div>
      {module.action && <Link className="module-panel__action" href={module.action.href} onClick={place.onNavigate} transitionTypes={place.transitionModule ? MODULE_SWITCH : undefined}>+ {module.action.label}</Link>}
    </>
  );
}

/** As páginas de um módulo, que se abrem e recolhem com mola. As que estão saindo já não recebem clique, foco nem leitura. */
function Pages({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion();
  const leaving = !useIsPresent();
  const closed = { height: reduced ? 'auto' : 0, opacity: 0 };
  return (
    <m.div className="law-navigation__pages" inert={leaving} aria-hidden={leaving || undefined} initial={closed} animate={{ height: 'auto', opacity: 1 }} exit={reduced ? { ...closed, transition: { duration: 0 } } : closed}
      transition={reduced ? { duration: 0.12 } : settleSpring}>{children}</m.div>
  );
}

/**
 * Um módulo do menu: o botão que abre e fecha e o painel com as suas páginas; o de página única (`direct`) é só o link dela. `pillId` liga a pílula do módulo atual, que é
 * a mesma em todos os itens do menu. Com o menu recolhido (`rail`), o nome vai para a dica e o painel flutua ao lado.
 */
export function NavModule({ module, active, open, panelId, pillId, pathname, badge, rail, order, onToggle, onNavigate }: {
  module: LawModule; active: boolean; open: boolean; panelId: string; pillId: string; pathname: string; badge?: DueBadge | null; rail: boolean; order: number; onToggle: () => void; onNavigate?: () => void;
}) {
  const icon = MODULE_ICONS[module.id];
  // Na gaveta não há mouse para a dica: o aviso do plano aparece escrito abaixo do módulo.
  const note = module.locked ?? badge?.label;
  const name = module.shortName ?? module.name;
  const hint = onNavigate ? { 'aria-description': note } : rail ? { 'aria-description': note, 'data-tip': open ? undefined : note ? `${name}: ${note}` : name } : tipProps(note);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  // O painel flutuante começa na altura do botão e sobe quando não cabe até a base da janela.
  useLayoutEffect(() => {
    if (!panel.current || !button.current) return;
    const top = Math.max(8, Math.min(button.current.getBoundingClientRect().top, window.innerHeight - panel.current.offsetHeight - 8));
    panel.current.style.top = rail && open ? `${top}px` : '';
  }, [rail, open]);
  // Só a troca de módulo move a pílula; abrir ou fechar outro módulo a leva junto com o item, sem animação.
  const pill = active && <m.span className="law-navigation__pill" layoutId={pillId} layoutDependency={module.id} transition={settleSpring} aria-hidden="true" />;
  const mark = <span className="law-navigation__mark" aria-hidden="true">{icon ? <Icon name={icon} size={22} /> : module.mark}</span>;
  const label = <span className="law-navigation__label">{name}</span>;
  const [only] = module.items;
  if (module.direct && only) {
    return (
      <section className="law-navigation__section" style={{ '--i': order } as CSSProperties}>
        <Link className={`law-navigation__module${active ? ' is-active' : ''}`} href={only.href} aria-current={isCurrentLink(pathname, only) ? 'page' : undefined} onClick={onNavigate} transitionTypes={active ? undefined : MODULE_SWITCH} {...hint}>
          {pill}{mark}{label}
        </Link>
      </section>
    );
  }
  const pages = <ModulePanel module={module} pathname={pathname} transitionModule={!active} onNavigate={onNavigate ?? (rail ? onToggle : undefined)} />;
  return (
    <section className="law-navigation__section" style={{ '--i': order } as CSSProperties}>
      <button ref={button} type="button" aria-haspopup={rail ? true : undefined} className={`law-navigation__module${active ? ' is-active' : ''}`} aria-expanded={open} aria-controls={panelId}
        aria-current={active ? 'true' : undefined} aria-disabled={module.locked ? true : undefined}
        onClick={() => { if (!module.locked) onToggle(); }} {...hint}>
        {pill}{mark}{label}
        {badge && !module.locked && <NavBadge badge={badge} />}
        <Icon className="law-navigation__chevron" name={module.locked ? 'lock' : 'chevron-down'} size={17} />
      </button>
      <div ref={panel} id={panelId} className="law-navigation__panel" hidden={rail && !open}>
        {open && rail && <p className="law-navigation__title">{name}</p>}
        {rail ? open && pages : (
          <AnimatePresence initial={false}>
            {open && <Pages key="pages">{pages}</Pages>}
          </AnimatePresence>
        )}
      </div>
      {onNavigate && module.locked && <p className="law-navigation__locked">{module.locked}</p>}
    </section>
  );
}
