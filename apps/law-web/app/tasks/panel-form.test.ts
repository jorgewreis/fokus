import { describe, expect, it, vi } from 'vitest';
import { DISCARD_EDITS_MESSAGE, confirmDiscardEdits, listedErrors } from './panel-form';

describe('listedErrors', () => {
  it('keeps only defined messages in object order', () => {
    expect(listedErrors({ cnj: 'Informe o número do processo.', title: undefined, days: 'Informe os dias.' }))
      .toEqual(['Informe o número do processo.', 'Informe os dias.']);
  });
});

describe('confirmDiscardEdits', () => {
  it('closes without asking when there is nothing to lose', async () => {
    const ask = vi.fn();
    await expect(confirmDiscardEdits(false, ask)).resolves.toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });

  it('asks before discarding edits and keeps them when the answer is no', async () => {
    const ask = vi.fn().mockResolvedValue(false);
    await expect(confirmDiscardEdits(true, ask)).resolves.toBe(false);
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ message: DISCARD_EDITS_MESSAGE, confirmLabel: 'Descartar', tone: 'danger' }));
  });
});
