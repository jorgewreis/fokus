import type { LawAuthorizationView, LawSessionView } from './law-api';

const ROLES = ['administrator', 'judge', 'lead', 'server'];

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Confere a forma mínima da sessão que o shell usa (assunto, instante e nomes de exibição); qualquer outra resposta vira erro de carregamento (REI-695, achado 18). */
export function isLawSessionView(value: unknown): value is LawSessionView {
  return isRecord(value)
    && typeof value.subject === 'string'
    && typeof value.authenticatedAt === 'number'
    && (value.displayName == null || typeof value.displayName === 'string')
    && (value.unitName == null || typeof value.unitName === 'string')
    && (value.unitTimeZone == null || typeof value.unitTimeZone === 'string');
}

/** Confere a forma mínima da autorização: o menu e as telas leem `role`, `permissions` e `policies` sem checar de novo. */
export function isLawAuthorizationView(value: unknown): value is LawAuthorizationView {
  return isRecord(value)
    && typeof value.role === 'string' && ROLES.includes(value.role)
    && typeof value.moduleEnabled === 'boolean'
    && Array.isArray(value.permissions) && value.permissions.every((item) => typeof item === 'string')
    && isRecord(value.policies) && Object.values(value.policies).every((item) => typeof item === 'boolean')
    && typeof value.substitute === 'boolean';
}
