import { afterEach, describe, expect, it } from 'vitest';
import {
  maySelfClaim,
  rememberSelfClaimPolicy,
  resetSelfClaimPolicies,
  selfClaimPolicyOf,
} from './self-claim-policy';

afterEach(() => {
  resetSelfClaimPolicies();
});

describe('maySelfClaim', () => {
  it('allows claiming a vacant task', () => {
    expect(maySelfClaim({ assigneeSubject: null, actorSubject: 'lead-synthetic', allowWhenAllocated: false })).toBe(true);
    expect(maySelfClaim({ assigneeSubject: undefined, actorSubject: 'lead-synthetic', allowWhenAllocated: undefined })).toBe(true);
  });

  it('blocks when another user holds the task and the flag forbids it', () => {
    expect(maySelfClaim({
      assigneeSubject: 'server-synthetic',
      actorSubject: 'lead-synthetic',
      allowWhenAllocated: false,
    })).toBe(false);
    expect(maySelfClaim({
      assigneeSubject: 'server-synthetic',
      actorSubject: 'lead-synthetic',
      allowWhenAllocated: undefined,
    })).toBe(false);
  });

  it('allows claiming from another user only when the flag permits', () => {
    expect(maySelfClaim({
      assigneeSubject: 'server-synthetic',
      actorSubject: 'lead-synthetic',
      allowWhenAllocated: true,
    })).toBe(true);
  });

  it('does not offer self-claim to who already holds the task', () => {
    expect(maySelfClaim({
      assigneeSubject: 'lead-synthetic',
      actorSubject: 'lead-synthetic',
      allowWhenAllocated: true,
    })).toBe(false);
  });
});

describe('self-claim policy catalog', () => {
  it('remembers the flag from task registration for later claims', () => {
    rememberSelfClaimPolicy('task-1', false);
    rememberSelfClaimPolicy('task-2', true);
    expect(selfClaimPolicyOf('task-1')).toBe(false);
    expect(selfClaimPolicyOf('task-2')).toBe(true);
    expect(selfClaimPolicyOf('missing')).toBeUndefined();
  });
});
