import { describe, expect, it } from 'vitest';
import { previewOutcome } from './new-process-preview-model';

describe('desfechos da prévia no cadastro (REI-859)', () => {
  it('mostra consultando, preenchido e sem resultado', () => {
    expect(previewOutcome({ status: 'loading' }, true)).toEqual({ kind: 'consulting' });
    expect(previewOutcome({
      status: 'ready',
      data: { available: true, found: true, class: { code: 1, name: 'A' }, subjects: [] },
    }, true)).toEqual({ kind: 'filled', source: 'datajud' });
    expect(previewOutcome({
      status: 'ready',
      data: { available: true, found: false, class: null, subjects: [] },
    }, true)).toEqual({ kind: 'empty' });
    expect(previewOutcome({ status: 'failed' }, true)).toEqual({ kind: 'empty' });
  });

  it('bloqueia a prévia em grau restrito', () => {
    expect(previewOutcome({ status: 'loading' }, false)).toEqual({ kind: 'blocked' });
  });
});
