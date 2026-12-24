'use client';

import { useEffect } from 'react';
import { supportPrefill } from './prefill';

/** Preenche o formulário com o que veio do Cloud e limpa o endereço. Quem confirma e envia continua sendo a pessoa. */
export function PrefillFromCloud({ formId }: { formId: string }) {
  useEffect(() => {
    const form = document.getElementById(formId);
    if (!location.hash || !(form instanceof HTMLFormElement)) return;
    for (const [name, value] of Object.entries(supportPrefill(location.hash))) {
      const field = form.elements.namedItem(name);
      if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) field.value = value;
    }
    history.replaceState(history.state, '', location.pathname);
  }, [formId]);
  return null;
}
