'use client';

import type { LawSignatureSettingsView } from '@fokus/contracts';
import { useEffect, useState } from 'react';
import { lawGet } from '../../lib/law-api';
import { personName } from './format';

export type SignatureValue = { signerSubject: string; systemName: string };

/** Reads the defaults of the space; `value` starts filled with them. */
export function useSignatureDefaults(base: string, enabled: boolean) {
  const [settings, setSettings] = useState<LawSignatureSettingsView | null>(null);
  const [value, setValue] = useState<SignatureValue>({ signerSubject: '', systemName: '' });
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    lawGet<LawSignatureSettingsView>(`${base}/signature-settings`).then(
      (result) => {
        if (!active) return;
        setSettings(result);
        const only = result.signers.length === 1 ? result.signers[0]!.subject : '';
        setValue({ signerSubject: result.signerSubject ?? only, systemName: result.systemName ?? '' });
      },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [base, enabled]);
  return { settings, value, setValue, failed };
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
