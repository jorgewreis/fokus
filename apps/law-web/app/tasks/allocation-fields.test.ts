import { describe, expect, it } from 'vitest';
import { allocationPayload, allocationSummary, type AllocationChoice } from './allocation-choice';

const automatic: AllocationChoice = { mode: 'automatic', assignee: '', allowSelfClaimWhenAllocated: false };
const directed: AllocationChoice = {
  mode: 'manual',
  assignee: 'server-synthetic',
  allowSelfClaimWhenAllocated: true,
};

describe('allocationPayload', () => {
  it('omits mode so the API applies the task rule and then the lottery', () => {
    expect(allocationPayload(automatic)).toEqual({});
    expect(allocationPayload({ ...automatic, allowSelfClaimWhenAllocated: true })).toEqual({});
  });

  it('sends only the directed assignee for chefia or administrator', () => {
    expect(allocationPayload(directed)).toEqual({ assigneeSubject: 'server-synthetic' });
    expect(allocationPayload({ ...directed, assignee: '' })).toEqual({});
  });
});

describe('allocationSummary', () => {
  it('names the automatic policy and the directed person', () => {
    expect(allocationSummary(automatic, null)).toBe('Automática (regra, senão sorteio)');
    expect(allocationSummary(directed, [{ subject: 'server-synthetic', displayName: 'Servidora Sintética', role: 'server' }]))
      .toBe('Manual (chefia ou administrador) · Servidora Sintética');
  });
});
