import { describe, expect, it } from 'vitest';
import { expeditionsCountText } from './linked-expeditions-model';

describe('expeditionsCountText (REI-857)', () => {
  it('usa o singular e o plural em português', () => {
    expect(expeditionsCountText(1)).toBe('1 expedição vinculada');
    expect(expeditionsCountText(0)).toBe('0 expedições vinculadas');
    expect(expeditionsCountText(3)).toBe('3 expedições vinculadas');
  });
});
