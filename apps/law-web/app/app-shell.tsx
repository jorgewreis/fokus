'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

const navigation = [
  { href: '/', label: 'Visão geral', mark: 'V' },
  { href: '/expeditions', label: 'Expedições', mark: 'E' },
  { href: '/tasks', label: 'Tarefas', mark: 'T' },
  { href: '/settings', label: 'Configurações', mark: 'C' },
] as const;

function NavigationLinks() {
  const pathname = usePathname();
  return (
    <ul className="app-navigation__list">
      {navigation.map((item) => {
        const current = item.href === '/' ? pathname === '/' : pathname === item.href || pathname.startsWith(`${item.href}/`);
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

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="law-app-shell">
      <a className="skip-link" href="#main-content">Pular para o conteúdo</a>
      <header className="app-topbar">
        <Link className="brand-lockup" href="/" aria-label="Fokus Law, início">
          <span className="brand-lockup__symbol" aria-hidden="true">F</span>
          <span><strong>fokus</strong><small>LAW</small></span>
        </Link>
        <div className="unit-context" aria-label="Contexto da unidade">
          <span className="unit-context__label">UNIDADE ATIVA</span>
          <strong>Vara Criminal · Ambiente de demonstração</strong>
          <span className="unit-context__privacy"><span aria-hidden="true">●</span> Dados fictícios</span>
        </div>
        <div className="app-topbar__user" aria-label="Sessão de demonstração">
          <span className="app-topbar__avatar" aria-hidden="true">JD</span>
          <span><strong>Joana Duarte</strong><small>Chefia · demonstração</small></span>
        </div>
      </header>
      <div className="app-frame">
        <aside className="app-sidebar" aria-label="Área de navegação">
          <p className="app-navigation__caption">ESPAÇO DE TRABALHO</p>
          <nav aria-label="Navegação principal"><NavigationLinks /></nav>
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
