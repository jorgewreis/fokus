import { describe, expect, it } from 'vitest';
import { isLawAuthorizationView, isLawSessionView } from './payload-guards';

const session = { subject: 's', userIdentifier: 'u', displayName: null, unitName: 'Vara', authenticatedAt: 1 };
const authorization = { role: 'lead', moduleEnabled: true, permissions: ['a.b'], policies: { x: true }, substitute: false };

describe('payload guards (REI-695)', () => {
  it('accepts the shapes the server sends', () => {
    expect(isLawSessionView(session)).toBe(true);
    expect(isLawSessionView({ ...session, support: { ticket: 't', expiresAt: 2 } })).toBe(true);
    expect(isLawAuthorizationView(authorization)).toBe(true);
  });
  it('rejects a body that is not the session', () => {
    expect(isLawSessionView(null)).toBe(false);
    expect(isLawSessionView([])).toBe(false);
    expect(isLawSessionView({ ...session, authenticatedAt: '1' })).toBe(false);
    expect(isLawSessionView({ error: 'oops' })).toBe(false);
  });
  it('rejects an authorization with an unknown role or loose lists', () => {
    expect(isLawAuthorizationView({ ...authorization, role: 'root' })).toBe(false);
    expect(isLawAuthorizationView({ ...authorization, permissions: [1] })).toBe(false);
    expect(isLawAuthorizationView({ ...authorization, policies: { x: 'yes' } })).toBe(false);
    expect(isLawAuthorizationView({ ...authorization, permissions: undefined })).toBe(false);
  });
});
