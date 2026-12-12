import { describe, expect, it } from 'vitest';
import { canSelfClaimAllocated, drawByDemand } from '../src/allocation.js';
import { resolveLawAuthorization, type LawRole } from '../src/authorization.js';
import { mayCreate } from '../src/expedition-routes.js';

const candidates = [
  { subject: 'busy-synthetic', openTasks: 4 },
  { subject: 'free-b-synthetic', openTasks: 1 },
  { subject: 'free-a-synthetic', openTasks: 1 },
];
const seeds = Array.from({ length: 64 }, (_, index) => `seed-${index}`);

describe('lottery allocation', () => {
  it('draws only among those with the fewest open tasks', () => {
    const winners = new Set(seeds.map((seed) => drawByDemand(candidates, seed)));
    expect([...winners].sort()).toEqual(['free-a-synthetic', 'free-b-synthetic']);
  });

  it('repeats a draw from the recorded seed, whatever the order of the candidates', () => {
    for (const seed of seeds) expect(drawByDemand([...candidates].reverse(), seed)).toBe(drawByDemand(candidates, seed));
  });

  it('indicates nobody without candidates', () => {
    expect(drawByDemand([], 'seed')).toBeUndefined();
  });
});

describe('naming an assignee at creation', () => {
  const profile = (role: LawRole) => resolveLawAuthorization({ role, entitlementActive: true, overrides: [], policies: {}, substitute: false })!;

  it('is reserved to who may assign', () => {
    expect(mayCreate(profile('server'), [undefined, null])).toBe(true);
    expect(mayCreate(profile('server'), [undefined, 'someone-synthetic'])).toBe(false);
    expect(mayCreate(profile('lead'), ['someone-synthetic'])).toBe(true);
  });
});

describe('self_claim with allocated assignee (REI-671)', () => {
  it('allows a vacant task and reclaim only when the persisted flag permits', () => {
    expect(canSelfClaimAllocated({ assigneeSubject: null, allowSelfClaimWhenAllocated: false }, 'lead-synthetic')).toBe(true);
    expect(canSelfClaimAllocated({
      assigneeSubject: 'server-synthetic', allowSelfClaimWhenAllocated: false,
    }, 'lead-synthetic')).toBe(false);
    expect(canSelfClaimAllocated({
      assigneeSubject: 'server-synthetic', allowSelfClaimWhenAllocated: true,
    }, 'lead-synthetic')).toBe(true);
    expect(canSelfClaimAllocated({
      assigneeSubject: 'lead-synthetic', allowSelfClaimWhenAllocated: true,
    }, 'lead-synthetic')).toBe(false);
  });
});
