'use client';

import { useCallback, useEffect, useRef } from 'react';
import { Icon } from '@fokus/ui';
import type { LawModule } from '../modules';
import { NavPanel } from './nav-panel';
import type { NavIdentity } from './nav-user-card';
import './nav-drawer.css';

/**
 * Menu do celular. O `dialog` só fecha depois da animação de saída, seja pelo botão, pelo Esc, por um toque fora ou ao navegar;
 * o foco volta sozinho ao botão que o abriu. Se a tela alarga, fecha na hora: o menu lateral tomou o lugar dele.
 */
export function NavDrawer({ open, pathname, modules, identity, onClosed }: {
  open: boolean; pathname: string; modules: readonly LawModule[]; identity?: NavIdentity; onClosed: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useCallback(async () => {
    const element = dialog.current;
    if (!element?.open || element.dataset.closing !== undefined) return;
    element.dataset.closing = '';
    await Promise.allSettled(element.getAnimations().map((animation) => animation.finished));
    element.close();
  }, []);
  useEffect(() => {
    const element = dialog.current;
    if (!element || !open) return undefined;
    delete element.dataset.closing;
    // Dentro do site da Vara, a gaveta começa abaixo da barra dele.
    element.dataset.embedded = element.closest<HTMLElement>('.law-app-shell')?.dataset.legacyHost ?? 'false';
    if (!element.open) element.showModal();
    const desktop = window.matchMedia('(min-width: 768px)');
    const widened = () => { if (desktop.matches) element.close(); };
    desktop.addEventListener('change', widened);
    // O navegador só deixa segurar o `cancel` do Esc uma vez: a tecla é tratada antes dele. Na janela, e não no dialog, porque a
    // lista da conta a escuta no documento: aberta, é ela que fecha, e a gaveta fica. Com outra janela por cima, como a busca, a tecla é dela.
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented && element.contains(event.target as Node)) { event.preventDefault(); void close(); } };
    window.addEventListener('keydown', escape);
    return () => { desktop.removeEventListener('change', widened); window.removeEventListener('keydown', escape); };
  }, [open, close]);
  return (
    <dialog id="mobile-navigation" className="app-mobile-menu" ref={dialog} aria-label="Navegação" onClose={onClosed}
      onCancel={(event) => { if (event.target !== event.currentTarget) return; event.preventDefault(); void close(); }}
      // Toque fora do painel: o alvo é o próprio dialog (o fundo é dele).
      onClick={(event) => { if (event.target === event.currentTarget) void close(); }}>
      <button className="app-mobile-menu__close" type="button" aria-label="Fechar" autoFocus onClick={() => void close()}>
        <Icon name="x" size={20} />
      </button>
      {open && <NavPanel pathname={pathname} modules={modules} identity={identity} onNavigate={() => void close()} />}
    </dialog>
  );
}
