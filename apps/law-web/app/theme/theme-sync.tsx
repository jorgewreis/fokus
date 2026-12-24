'use client';

import { useToast } from '@fokus/ui';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { lawQuery } from '../../lib/law-query';
import { isSavedTheme, THEME_PATH, type SavedTheme } from './theme';
import { applySavedTheme, connectAccount } from './use-theme';

/** Liga o tema à conta da pessoa (REI-888). `initial` é o que o servidor já leu; sem ele, o navegador lê. */
export function ThemeSync({ initial }: { initial: SavedTheme | null }) {
  const toast = useToast();
  const saved = useQuery({ ...lawQuery<SavedTheme>(THEME_PATH, isSavedTheme), initialData: initial ?? undefined, staleTime: Infinity });
  const choice = saved.data?.choice;
  useEffect(() => { if (choice !== undefined) applySavedTheme(choice); }, [choice]);
  useEffect(() => connectAccount(() => {
    toast({ message: 'O tema mudou nesta tela, mas não foi possível salvá-lo na sua conta.', tone: 'alert' });
  }), [toast]);
  return null;
}
