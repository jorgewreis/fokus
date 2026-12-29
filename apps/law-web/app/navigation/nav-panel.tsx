'use client';

import * as m from 'motion/react-m';
import { useEffect, useId, useRef, useState, type FocusEvent, type PointerEvent } from 'react';
import { Icon } from '@fokus/ui';
import { useDueBadge } from './due-badge';
import { moduleForPath, type LawModule, type ModuleId } from '../modules';
import { NavBrand } from './nav-brand';
import { NavModule } from './nav-item';
import { saveRail } from './nav-rail';
import { useNavEntry } from './nav-entry';
import { NavSuggestions } from './nav-suggestions';
import { useNavLight } from './use-nav-light';
import { NavUserCard, type NavIdentity } from './nav-user-card';

/** Leva a posição do ponteiro ao item sob ele, para a faixa de luz (navigation.css). Só escreve uma variável: nada é redesenhado pelo React. */
function followPointer(event: PointerEvent<HTMLElement>) {
  const item = (event.target as Element).closest<HTMLElement>('button, a');
  if (item) item.style.setProperty('--hx', `${Math.round(event.clientX - item.getBoundingClientRect().left)}px`);
}

/**
 * Menu lateral (REI-876): marca, quem está na sessão, módulos, divisor e rodapé com a Gestão do Sistema e o Sair.
 * Os destinos e as permissões vêm prontos do catálogo (`visibleModules`); aqui só se desenha. `onNavigate` marca a
 * gaveta do celular, que fecha ao navegar e não recolhe. Recolhido (REI-880), o menu mostra só os ícones, e as páginas de um
 * módulo abrem num painel ao lado.
 */
export function NavPanel({ pathname, modules, identity, initialRail = false, onNavigate }: {
  pathname: string; modules: readonly LawModule[]; identity?: NavIdentity; initialRail?: boolean; onNavigate?: () => void;
}) {
  const routeModule = moduleForPath(pathname);
  const [rail, setRail] = useState(initialRail);
  const [shown, setShown] = useState<{ route: ModuleId | null; expanded: ModuleId | null }>({ route: routeModule, expanded: rail ? null : routeModule });
  // Ao mudar de módulo, abre o módulo da página nova; o que a pessoa abriu antes à mão se fecha.
  if (shown.route !== routeModule) setShown({ route: routeModule, expanded: rail ? null : routeModule });
  const id = useId();
  const due = useDueBadge(modules.some((module) => module.id === 'expedicoes' && !module.locked && module.items.some((item) => item.permission === 'work.read')));
  const panel = useRef<HTMLElement>(null);
  useNavLight(panel, !onNavigate);
  useNavEntry(panel, !onNavigate && identity !== undefined);
  const floating = rail && shown.expanded !== null;
  const show = (expanded: ModuleId | null) => setShown({ route: routeModule, expanded });
  function toggleRail() {
    saveRail(!rail);
    setRail(!rail);
    show(rail ? routeModule : null);
  }
  // O painel ao lado fecha com Escape, com um clique fora ou quando a janela muda de tamanho.
  useEffect(() => {
    if (!floating) return undefined;
    const close = () => setShown((current) => ({ ...current, expanded: null }));
    const outside = (event: Event) => { if (!(event.target as Element).closest?.('.law-navigation__section')) close(); };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      panel.current?.querySelector<HTMLElement>('.law-navigation__module[aria-expanded="true"]')?.focus();
      close();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    window.addEventListener('resize', close);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); window.removeEventListener('resize', close); };
  }, [floating]);
  // O teclado saiu do módulo aberto: o painel não fica para trás.
  const leave = (event: FocusEvent<HTMLElement>) => {
    if (floating && event.relatedTarget && !event.target.closest('.law-navigation__section')?.contains(event.relatedTarget)) show(null);
  };
  const draw = (module: LawModule, order: number) => {
    const open = module.id === shown.expanded && !module.locked;
    return (
      <NavModule key={module.id} module={module} active={module.id === routeModule} open={open} panelId={`${id}-${module.id}`} pillId={`${id}-pill`} pathname={pathname} badge={module.id === 'expedicoes' ? due : null} rail={rail} order={order}
        onToggle={() => show(open ? null : module.id)} onNavigate={onNavigate} />
    );
  };
  const footer = modules.filter((module) => module.footer);
  return (
    <nav ref={panel} id={id} data-rail={rail || undefined} onBlur={leave} data-tip-beside="" className="law-navigation" aria-label={onNavigate ? 'Navegação móvel' : 'Navegação principal'} onPointerMove={followPointer}>
      <span className="law-navigation__shine" aria-hidden="true"><span /></span>
      <span className="law-navigation__rim" aria-hidden="true" />
      <NavBrand onNavigate={onNavigate} />
      {identity && <NavUserCard identity={identity} onNavigate={onNavigate} />}
      <m.div layoutScroll className="law-navigation__scroll">{modules.filter((module) => !module.footer).map(draw)}</m.div>
      {(footer.length > 0 || identity) && (
        <div className="law-navigation__footer">
          {footer.map((module, index) => draw(module, modules.length - footer.length + index))}
          {identity && (
            <div className="law-navigation__last">
              <NavSuggestions pathname={pathname} rail={rail} onNavigate={onNavigate} />
              <button type="button" className="law-navigation__exit" disabled={identity.leaving} data-tip={rail ? 'Sair' : undefined} onClick={identity.logout}>
                <span className="law-navigation__mark" aria-hidden="true"><Icon name="log-out" size={22} /></span>
                <span className="law-navigation__label">Sair</span>
              </button>
            </div>
          )}
          {!onNavigate && (
            <button type="button" className="law-navigation__orb" aria-label={rail ? 'Expandir menu' : 'Recolher menu'} aria-expanded={!rail} aria-controls={id} onClick={toggleRail}>
              <Icon name={rail ? 'panel-left-open' : 'panel-left-close'} size={16} />
            </button>
          )}
        </div>
      )}
    </nav>
  );
}
