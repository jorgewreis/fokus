'use client';

import type { LawSignatureSettingsView } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { lawQuery } from '../../lib/law-query';
import { personName } from './format';

export type SignatureValue = { signerSubject: string; systemName: string };

/** Reads the defaults of the space; `value` starts filled with them. */
export function useSignatureDefaults(base: string, enabled: boolean) {
  const query = useQuery({ ...lawQuery<LawSignatureSettingsView>(`${base}/signature-settings`), enabled });
  const settings = query.data ?? null;
  // Até a pessoa mexer, o valor é o padrão do espaço (com um signatário só, ele já vem escolhido).
  const [edited, setValue] = useState<SignatureValue | null>(null);
  const only = settings?.signers.length === 1 ? settings.signers[0]!.subject : '';
  const value: SignatureValue = edited ?? { signerSubject: settings?.signerSubject ?? only, systemName: settings?.systemName ?? '' };
  return { settings, value, setValue, failed: query.isError };
}

export function SignatureFields({ settings, value, disabled, onChange }: {
  settings: LawSignatureSettingsView; value: SignatureValue; disabled?: boolean; onChange: (value: SignatureValue) => void;
}) {
  return (
    <>
      <label>Quem assina
        <select value={value.signerSubject} disabled={disabled}
          onChange={(event) => onChange({ ...value, signerSubject: event.target.value })}>
          <option value="">Não definido</option>
          {settings.signers.map((signer) => <option key={signer.subject} value={signer.subject}>{personName(signer)}</option>)}
        </select>
      </label>
      <label>Sistema em que se assina
        <input value={value.systemName} maxLength={120} disabled={disabled}
          onChange={(event) => onChange({ ...value, systemName: event.target.value })} />
      </label>
    </>
  );
}
