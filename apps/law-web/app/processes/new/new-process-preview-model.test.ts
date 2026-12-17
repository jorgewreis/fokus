import { describe, expect, it } from 'vitest';
import {
  previewFilledFieldHelp,
  previewFilledSeal,
  previewOutcome,
} from './new-process-preview-model';

describe('desfechos da prévia no cadastro (REI-859 / REI-863)', () => {
  it('mostra consultando, preenchido com a fonte e sem resultado', () => {
    expect(previewOutcome({ status: 'loading' }, true)).toEqual({ kind: 'consulting' });
    expect(previewOutcome({
      status: 'ready',
      data: { available: true, found: true, source: 'datajud', class: { code: 1, name: 'A' }, subjects: [] },
    }, true)).toEqual({ kind: 'filled', source: 'datajud' });
    expect(previewOutcome({
      status: 'ready',
      data: { available: true, found: true, source: 'djen', class: { code: 1, name: 'A' }, subjects: [] },
    }, true)).toEqual({ kind: 'filled', source: 'djen' });
    expect(previewOutcome({
      status: 'ready',
      data: { available: true, found: false, source: null, class: null, subjects: [] },
    }, true)).toEqual({ kind: 'empty' });
    expect(previewOutcome({ status: 'failed' }, true)).toEqual({ kind: 'empty' });
  });

  it('bloqueia a prévia em grau restrito', () => {
    expect(previewOutcome({ status: 'loading' }, false)).toEqual({ kind: 'blocked' });
  });

  it('nomeia a fonte no selo e na ajuda dos campos', () => {
    expect(previewFilledSeal('datajud')).toBe('Preenchido pelo DataJud');
    expect(previewFilledSeal('djen')).toBe('Preenchido pelo DJEN');
    expect(previewFilledFieldHelp('djen', 'class')).toBe('Preenchida pelo DJEN e bloqueada para edição.');
    expect(previewFilledFieldHelp('datajud', 'subjects')).toBe('Preenchidos pelo DataJud e bloqueados para edição.');
  });
});
