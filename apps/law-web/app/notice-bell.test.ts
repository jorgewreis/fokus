import { describe, expect, it } from 'vitest';
import { LAW_NOTICE_CHANNELS, LAW_NOTICE_FREQUENCIES } from '@fokus/contracts';
import { bellLabel, CHANNEL_LABELS, FREQUENCY_LABELS } from './notice-bell-model';

describe('sino de avisos (REI-840)', () => {
  it('mostra o contador e o texto para leitor de tela', () => {
    expect(bellLabel(0)).toEqual({ badge: null, label: 'Avisos, nenhum novo' });
    expect(bellLabel(1)).toEqual({ badge: '1', label: 'Avisos, 1 novo' });
    expect(bellLabel(120)).toEqual({ badge: '99+', label: 'Avisos, 120 novos' });
  });

  it('tem rótulo para cada canal e frequência do contrato', () => {
    expect(LAW_NOTICE_CHANNELS.every((channel) => CHANNEL_LABELS[channel])).toBe(true);
    expect(LAW_NOTICE_FREQUENCIES.every((frequency) => FREQUENCY_LABELS[frequency])).toBe(true);
  });
});
