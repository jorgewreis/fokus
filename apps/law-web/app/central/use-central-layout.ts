'use client';

import { defaultLawCentralLayout, isLawCentralLayout } from '@fokus/contracts';
import { lawGet } from '../../lib/law-api';
import { usePanelPreference } from './use-panel-preference';

const PATH = '/me/view-preferences/central';

async function readCentralLayout() {
  const stored = await lawGet<unknown>(PATH);
  return { layout: isLawCentralLayout(stored) ? stored : defaultLawCentralLayout(), settings: null };
}

/**
 * The layout of the signed-in user, saved in the API. The API stores it for display only: every
 * widget asks the API for its own data, so a stored layout never grants access to anything.
 */
export function useCentralLayout() {
  return usePanelPreference(PATH, defaultLawCentralLayout, readCentralLayout);
}
