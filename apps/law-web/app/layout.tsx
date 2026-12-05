import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import 'fokus-styles';
import { AppShell } from './app-shell';
import './styles.css';

export const metadata: Metadata = {
  title: 'Fokus Law | Vara',
  description: 'Workspace piloto para expedições e tarefas jurídicas.',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="pt-BR" data-fs-brand="corporate">
      <body><AppShell>{children}</AppShell></body>
    </html>
  );
}
