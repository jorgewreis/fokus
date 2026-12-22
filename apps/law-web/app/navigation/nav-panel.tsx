'use client';

import * as m from 'motion/react-m';
import { useId, useRef, useState, type PointerEvent } from 'react';
import { Icon } from '@fokus/ui';
import { useDueBadge } from './due-badge';
import { moduleForPath, type LawModule, type ModuleId } from '../modules';
import { NavBrand } from './nav-brand';
import { NavModule } from './nav-item';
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
 * gaveta do celular, que fecha ao navegar.
 */
export function NavPanel({ pathname, modules, identity, onNavigate }: {
  pathname: string; modules: readonly LawModule[]; identity?: NavIdentity; onNavigate?: () => void;
}) {
  const routeModule = moduleForPath(pathname);
  const [shown, setShown] = useState<{ route: ModuleId | null; expanded: ModuleId | null }>({ route: routeModule, expanded: routeModule });
  // Ao mudar de módulo, abre o módulo da página nova; o que a pessoa abriu antes à mão se fecha.
  if (shown.route !== routeModule) setShown({ route: routeModule, expanded: routeModule });
  const id = useId();
  const due = useDueBadge(modules.some((module) => module.id === 'expedicoes' && !module.locked && module.items.some((item) => item.permission === 'work.read')));
  const panel = useRef<HTMLElement>(null);
  useNavLight(panel, !onNavigate);
  const draw = (module: LawModule) => {
    const open = module.id === shown.expanded && !module.locked;
    return (
      <NavModule key={module.id} module={module} active={module.id === routeModule} open={open} panelId={`${id}-${module.id}`} pillId={`${id}-pill`} pathname={pathname} badge={module.id === 'expedicoes' ? due : null}
        onToggle={() => setShown({ route: routeModule, expanded: open ? null : module.id })} onNavigate={onNavigate} />
    );
  };
  const footer = modules.filter((module) => module.footer);
  return (
    <nav ref={panel} data-tip-beside="" className="law-navigation" aria-label={onNavigate ? 'Navegação móvel' : 'Navegação principal'} onPointerMove={followPointer}>
      <span className="law-navigation__shine" aria-hidden="true"><span /></span>
      <span className="law-navigation__rim" aria-hidden="true" />
      <NavBrand onNavigate={onNavigate} />
      {identity && <NavUserCard identity={identity} onNavigate={onNavigate} />}
      <m.div layoutScroll className="law-navigation__scroll">{modules.filter((module) => !module.footer).map(draw)}</m.div>
      {(footer.length > 0 || identity) && (
        <div className="law-navigation__footer">
          {footer.map(draw)}
          {identity && (
            <button type="button" className="law-navigation__exit" disabled={identity.leaving} onClick={identity.logout}>
              <span className="law-navigation__mark" aria-hidden="true"><Icon name="log-out" size={22} /></span>
              <span>Sair</span>
            </button>
          )}
        </div>
      )}
    </nav>
  );
}
