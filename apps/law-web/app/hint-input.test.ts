import { describe, expect, it } from 'vitest';
import { showsHints } from './hint-input';

describe('dica conforme o modo de uso', () => {
  it('some no toque e volta com o mouse ou o teclado', () => {
    expect(showsHints(null, false)).toBe(false);
    expect(showsHints({ type: 'pointerdown', pointerType: 'touch' }, true)).toBe(false);
    expect(showsHints({ type: 'pointermove', pointerType: 'mouse' }, false)).toBe(true);
    expect(showsHints({ type: 'pointerdown', pointerType: 'pen' }, false)).toBe(true);
    expect(showsHints({ type: 'keydown' }, false)).toBe(true);
  });
});
