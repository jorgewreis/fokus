import { describe, expect, it } from 'vitest';
import { supportPrefill } from './prefill';

const link = (values: Record<string, string>) => `#${new URLSearchParams(values)}`;
const complete = { organizationId: 'comarca-modelo', unitId: 'vara-2', ticket: 'CH-0142', reason: 'Conferir o módulo Expedições & prazos' };

describe('preenchimento da entrada de suporte pelo Fokus Cloud', () => {
  it('lê a unidade, o chamado e o motivo do fragmento do endereço', () => {
    expect(supportPrefill(link(complete))).toEqual(complete);
  });
  it('ignora o que falta, o que foge do formato e o que não é da tela', () => {
    expect(supportPrefill('')).toEqual({});
    expect(supportPrefill(link({ ticket: 'CH-0142', outro: 'x' }))).toEqual({ ticket: 'CH-0142' });
    expect(supportPrefill(link({ ...complete, unitId: '../outra', ticket: 'CH' }))).toEqual({ organizationId: complete.organizationId, reason: complete.reason });
    expect(supportPrefill(link({ reason: 'x'.repeat(501) }))).toEqual({});
  });
});
