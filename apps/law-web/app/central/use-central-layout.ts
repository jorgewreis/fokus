'use client';

import { defaultLawCentralLayout, isLawCentralLayout, type LawCentralLayout } from '@fokus/contracts';
import { usePanelPreference } from './use-panel-preference';

const PATH = '/me/view-preferences/central';

const parseCentralLayout = (stored: unknown): LawCentralLayout => (isLawCentralLayout(stored) ? stored : defaultLawCentralLayout());

/**
 * The layout of the signed-in user, saved in the API. The API stores it for display only: every
 * widget asks the API for its own data, so a stored layout never grants access to anything.
 */
export function useCentralLayout() {
  return usePanelPreference(PATH, parseCentralLayout, defaultLawCentralLayout);
}
