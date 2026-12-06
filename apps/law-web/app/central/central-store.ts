'use client';

import { defaultLawCentralLayout, type LawCentralLayout } from '@fokus/contracts';
import { create } from 'zustand';

/** Local state of the central page: the layout being shown and whether the Display menu is open. */
type CentralState = {
  layout: LawCentralLayout;
  displayOpen: boolean;
  setLayout: (layout: LawCentralLayout) => void;
  setDisplayOpen: (open: boolean) => void;
};

export const useCentralStore = create<CentralState>()((set) => ({
  layout: defaultLawCentralLayout(),
  displayOpen: false,
  setLayout: (layout) => set({ layout }),
  setDisplayOpen: (displayOpen) => set({ displayOpen }),
}));
