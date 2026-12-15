'use client';

import { create } from 'zustand';

/** Estado do menu de exibição da Central. */
type CentralState = {
  displayOpen: boolean;
  setDisplayOpen: (open: boolean) => void;
};

export const useCentralStore = create<CentralState>()((set) => ({
  displayOpen: false,
  setDisplayOpen: (displayOpen) => set({ displayOpen }),
}));
