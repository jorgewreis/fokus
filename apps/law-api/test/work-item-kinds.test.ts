import { describe, expect, it } from 'vitest';
import { isTaskKindCode } from '../src/work-item-kinds.js';

describe('task kinds (REI-566)', () => {
  it('treats every item type except expedition and determination as a task', () => {
    expect(isTaskKindCode('task')).toBe(true);
    expect(isTaskKindCode('diligencia')).toBe(true);
    expect(isTaskKindCode('expedition')).toBe(false);
    expect(isTaskKindCode('determination')).toBe(false);
  });
});
