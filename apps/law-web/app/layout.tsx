import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import 'fokus-styles';
import { AppShell } from './app-shell';
import { themeBootScript } from './theme/theme';
import '@fontsource/bebas-neue/latin-400.css';
import '@fontsource/google-sans/latin-400.css';
import '@fontsource/google-sans/latin-500.css';
import '@fontsource/google-sans/latin-600.css';
import '@fontsource/google-sans/latin-700.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-600.css';
import './styles.css';
import './chart-tokens.css';
import './kpi.css';
import './motion.css';
import './feedback.css';
import './skeleton.css';
import './illustrations.css';
import './typography.css';
import './controls.css';

export const metadata: Metadata = {
  title: 'Fokus Law | Vara',
  description: 'Workspace piloto para expedições e tarefas jurídicas.',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    // O script marca o <html> com o tema antes da primeira pintura; os atributos que ele grava não vêm do servidor.
    <html lang="pt-BR" data-fs-brand="corporate" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeBootScript }} /></head>
      <body><AppShell>{children}</AppShell></body>
    </html>
  );
}
