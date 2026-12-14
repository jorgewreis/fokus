'use client';

import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { getLawQueryClient } from '../lib/law-query';

export function LawQueryProvider({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={getLawQueryClient()}>{children}</QueryClientProvider>;
}
