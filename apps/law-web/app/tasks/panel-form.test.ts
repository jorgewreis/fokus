import { afterEach, describe, expect, it, vi } from 'vitest';
import { DISCARD_EDITS_MESSAGE, confirmDiscardEdits, listedErrors } from './panel-form';

describe('listedErrors', () => {
  it('keeps only defined messages in object order', () => {
    expect(listedErrors({ cnj: 'Informe o número do processo.', title: undefined, days: 'Informe os dias.' }))
      .toEqual(['Informe o número do processo.', 'Informe os dias.']);
  });
});

describe('confirmDiscardEdits', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('closes without asking when there is nothing to lose', () => {
    const confirm = vi.fn();
    vi.stubGlobal('confirm', confirm);
    expect(confirmDiscardEdits(false)).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('asks before discarding edits', () => {
    const confirm = vi.fn().mockReturnValue(false);
    vi.stubGlobal('confirm', confirm);
    expect(confirmDiscardEdits(true)).toBe(false);
    expect(confirm).toHaveBeenCalledWith(DISCARD_EDITS_MESSAGE);
  });
});
