import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { readServerSession, readServerTheme } from '../lib/server-session';
import type { ReactNode } from 'react';
import './fokus-styles.scss';
import './brand-law.css';
import { AppShell } from './app-shell';
import { navEntryScript } from './navigation/nav-entry-script';
import { railFromCookie } from './navigation/nav-rail';
import { themeBootScript } from './theme/theme';
import '@fontsource/bebas-neue/latin-400.css';
import '@fontsource/google-sans/latin-400.css';
import '@fontsource/google-sans/latin-500.css';
import '@fontsource/google-sans/latin-600.css';
import '@fontsource/google-sans/latin-700.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-600.css';
import './styles.css';
import './glass.css';
import './topbar-mobile.css';
import './navigation/navigation.css';
import './chart-tokens.css';
import './kpi.css';
import './motion.css';
import './feedback.css';
import './skeleton.css';
import './illustrations.css';
import './typography.css';
import './controls.css';
import './buttons.css';

export const metadata: Metadata = {
  title: 'Fokus Law | Vara',
  description: 'Workspace piloto para expedições e tarefas jurídicas.',
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  // A sessão é lida no servidor, antes da primeira pintura (Etapa 3b). Ler os cabeçalhos sempre, mesmo sem a API
  // configurada, é o que mantém as páginas dinâmicas: uma página pré-renderizada no build nunca leria a sessão.
  const incoming = await headers();
  const request = {
    apiUrl: process.env.LAW_API_INTERNAL_URL,
    cookie: incoming.get('cookie') ?? '',
    forwardedFor: incoming.get('x-forwarded-for'),
  };
  const [initialSession, initialTheme] = await Promise.all([readServerSession(request), readServerTheme(request)]);
  return (
    // O script marca o <html> com o tema antes da primeira pintura; os atributos que ele grava não vêm do servidor.
    <html lang="pt-BR" data-fs-brand="law" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeBootScript(initialTheme?.choice) + ';' + navEntryScript }} /></head>
      <body><AppShell initialSession={initialSession} initialTheme={initialTheme} initialRail={railFromCookie(request.cookie)}>{children}</AppShell></body>
    </html>
  );
}
