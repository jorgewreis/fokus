'use client';

import { Button, Dialog, Icon } from '@fokus/ui';
import { AnimatePresence } from 'motion/react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { formatInCourt, todayInCourt } from '../lib/dates';
import { breadcrumb, type LawModule } from './modules';
import { setSlashEnabled, useSlashEnabled } from './slash-shortcut';
import { useTheme } from './theme/use-theme';

export function Breadcrumb({ pathname, modules }: { pathname: string; modules: readonly LawModule[] }) {
  return (
    <nav className="topbar-crumbs" aria-label="Trilha de navegação">
      <ol>
        {breadcrumb(pathname, modules).map((crumb, index, all) => (
          <li key={crumb.label}>
            {crumb.href && index < all.length - 1 ? <Link href={crumb.href}>{crumb.label}</Link>
              : <span aria-current={index === all.length - 1 ? 'page' : undefined}>{crumb.label}</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** "Seg, 21 dez 2026", no fuso da unidade; vira sozinha à meia-noite de lá. */
export function CourtToday() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const text = formatInCourt(now, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replace(/\./g, '').replace(/ de /g, ' ');
  return <time className="topbar-date" dateTime={todayInCourt(now)} suppressHydrationWarning>{text.charAt(0).toUpperCase() + text.slice(1)}</time>;
}

/** Troca direta entre claro e escuro; "Sistema" fica no menu da conta. */
export function ThemeToggle() {
  const { resolved, setChoice } = useTheme();
  const next = resolved === 'dark' ? 'light' : 'dark';
  return (
    <button type="button" className="notice-bell__trigger topbar-action topbar-action--theme" aria-label={`Mudar para o tema ${next === 'dark' ? 'escuro' : 'claro'}`} onClick={() => setChoice(next)}>
      <Icon name={next === 'dark' ? 'moon' : 'sun'} size={18} />
    </button>
  );
}

export function HelpButton() {
  const [open, setOpen] = useState(false);
  const slash = useSlashEnabled();
  return (
    <>
      <button type="button" className="notice-bell__trigger topbar-action" aria-label="Ajuda" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Icon name="circle-help" size={18} />
      </button>
      <AnimatePresence>
        {open && (
          <Dialog placement="center" className="confirm-dialog law-panel" aria-labelledby="topbar-help-title" dismissOnBackdrop onDismiss={() => setOpen(false)}>
            <h2 id="topbar-help-title">Ajuda</h2>
            <p>A busca abre com a tecla / ou com Ctrl K (⌘ K no Mac). Ela encontra telas do menu, processos pelo número CNJ completo, tarefas pelo código TAR, e procura um texto nos processos, contatos e tarefas que o seu perfil pode ver.</p>
            <p>Nos resultados, use as setas para escolher, Enter para abrir e Esc para fechar.</p>
            <p><label><input type="checkbox" checked={slash} onChange={(event) => setSlashEnabled(event.target.checked)} /> Abrir a busca com a tecla /</label></p>
            <div className="confirm-dialog__actions"><Button appearance="primary" onClick={() => setOpen(false)}>Fechar</Button></div>
          </Dialog>
        )}
      </AnimatePresence>
    </>
  );
}
