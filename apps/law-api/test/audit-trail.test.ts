import { describe, expect, it } from 'vitest';
import { changesOf } from '../src/audit-trail.js';
import { hasLawPermission, resolveLawAuthorization, type LawRole } from '../src/authorization.js';

describe('allocation trail', () => {
  it('reads the allocation out of each kind of event', () => {
    expect(changesOf('work.expedition.created', 'expedition', { allocations: [{ taskId: 'a', assigneeSubject: null, origin: null }] }))
      .toEqual([{ taskId: 'a', mode: 'open', assigneeSubject: null }]);
    expect(changesOf('work.task.created_standalone', 'b', { assigneeSubject: 'p', allocationOrigin: 'rule' }))
      .toEqual([{ taskId: 'b', mode: 'rule', assigneeSubject: 'p' }]);
    expect(changesOf('work.assignment.confirmed', 'c', { assigneeSubject: 'p' })[0]!.mode).toBe('confirmation');
    expect(changesOf('work.allocation.lottery', 'd', { assigneeSubject: 'p', draw: { seed: 's', candidates: [] } })[0])
      .toMatchObject({ mode: 'lottery', draw: { seed: 's' } });
    expect(changesOf('work.task.stage_changed', 'e', {})).toEqual([]);
  });

  it('is restricted to the audit profiles', () => {
    const allowed = (role: LawRole) => hasLawPermission(
      resolveLawAuthorization({ role, entitlementActive: true, overrides: [], policies: {}, substitute: false })!, 'audit.read');
    expect([allowed('administrator'), allowed('lead'), allowed('server')]).toEqual([true, true, false]);
  });
});
