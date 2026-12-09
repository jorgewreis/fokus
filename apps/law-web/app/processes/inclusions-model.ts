export type ProcessInclusion = {
  includedSubject: string;
  validFrom: string;
  validUntil: string | null;
  grantedBySubject: string;
  revokedAt: string | null;
};

export type InclusionMember = {
  subject: string;
  displayName: string | null;
  role: 'administrator' | 'judge' | 'lead' | 'server';
  status: 'active' | 'suspended';
};

/** Inclusões ainda vigentes (não revogadas). */
export function activeInclusions(items: readonly ProcessInclusion[]): ProcessInclusion[] {
  return items.filter((item) => item.revokedAt === null);
}

/** Membros ativos da unidade que ainda não têm inclusão vigente neste processo. */
export function grantableMembers(
  members: readonly InclusionMember[],
  inclusions: readonly ProcessInclusion[],
): InclusionMember[] {
  const open = new Set(activeInclusions(inclusions).map((item) => item.includedSubject));
  return members.filter((member) => member.status === 'active' && !open.has(member.subject));
}

export function memberLabel(member: Pick<InclusionMember, 'displayName' | 'subject'>): string {
  return member.displayName?.trim() || member.subject;
}

/** Administrador só pode receber inclusão com prazo; demais papéis aceitam sem validade. */
export function requiresValidUntil(role: InclusionMember['role']): boolean {
  return role === 'administrator';
}

/**
 * Converte o valor de `datetime-local` para ISO. Vazio → null.
 * Rejeita data inválida ou no passado/agora (a API exige futuro).
 */
export function validUntilFromLocal(value: string): { ok: true; iso: string | null } | { ok: false; reason: 'invalid' | 'past' } {
  const trimmed = value.trim();
  if (!trimmed) return { ok: true, iso: null };
  const parsed = new Date(trimmed);
  if (!Number.isFinite(parsed.getTime())) return { ok: false, reason: 'invalid' };
  if (parsed.getTime() <= Date.now()) return { ok: false, reason: 'past' };
  return { ok: true, iso: parsed.toISOString() };
}

export function validityLabel(inclusion: Pick<ProcessInclusion, 'validUntil'>, format: (iso: string) => string): string {
  return inclusion.validUntil ? `até ${format(inclusion.validUntil)}` : 'sem prazo';
}
