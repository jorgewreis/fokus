import type { ReactNode } from 'react';

export interface PageShellProps {
  children: ReactNode;
}

export function PageShell({ children }: PageShellProps) {
  return (
    <main className="page-shell">
      <header className="page-shell__header">
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- shared package stays framework-agnostic. */}
        <a className="page-shell__brand" href="/" aria-label="Fokus Law, início">
          Fokus Law
        </a>
        <span className="page-shell__context">Piloto independente</span>
      </header>
      <div className="page-shell__content">{children}</div>
    </main>
  );
}
