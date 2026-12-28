import { describe, expect, it } from 'vitest';
import { LAW_NOTICE_CHANNELS, LAW_NOTICE_FREQUENCIES, LAW_NOTICE_PREFERENCE_TYPES, LAW_NOTICE_TYPE_LABELS } from '@fokus/contracts';
import { bellLabel, CHANNEL_LABELS, FREQUENCY_LABELS, nextFrequency, NOTICE_GROUPS } from './notice-bell-model';

describe('sino de avisos (REI-840)', () => {
  it('mostra o contador e o texto para leitor de tela', () => {
    expect(bellLabel(0)).toEqual({ badge: null, label: 'Avisos, nenhum novo' });
    expect(bellLabel(1)).toEqual({ badge: '1', label: 'Avisos, 1 novo' });
    expect(bellLabel(120)).toEqual({ badge: '99+', label: 'Avisos, 120 novos' });
  });

  it('todo tipo tem nome em português', () => expect(LAW_NOTICE_PREFERENCE_TYPES.filter((type) => !LAW_NOTICE_TYPE_LABELS[type])).toEqual([]));
  it('mostra cada tipo do contrato uma vez, menos o de teste', () => {
    expect(NOTICE_GROUPS.flatMap((group) => group.types).sort()).toEqual(LAW_NOTICE_PREFERENCE_TYPES.filter((type) => type !== 'test').sort());
  });

  it('troca de opção em ciclo, pulando a que o tipo não aceita', () => {
    expect([nextFrequency('invite', 'immediate'), nextFrequency('invite', 'digest'), nextFrequency('invite', 'off')]).toEqual(['digest', 'off', 'immediate']);
    expect([nextFrequency('tasks', 'digest'), nextFrequency('tasks', 'off')]).toEqual(['off', 'digest']);
  });

  it('tem rótulo para cada canal e frequência do contrato', () => {
    expect(LAW_NOTICE_CHANNELS.every((channel) => CHANNEL_LABELS[channel])).toBe(true);
    expect(LAW_NOTICE_FREQUENCIES.every((frequency) => FREQUENCY_LABELS[frequency])).toBe(true);
  });
});
