/** Erros de domínio da autorização, separados do serviço (REI-777). */
export class AuthorizationDeniedError extends Error {}
export class UnitPolicyDeniedError extends Error {}
export class InvalidAssignmentError extends Error {}
export class WorkItemNotFoundError extends Error {}
export class WorkItemClosedError extends Error {}
export class ProcessInclusionTargetNotFoundError extends Error {}
export class InvalidRoleProfileError extends Error {}
export class RoleProfileNotFoundError extends Error {}
export class UnitMemberNotFoundError extends Error {}
/** Ajuste por setor com permissão desconhecida, repetida ou com trava (REI-838). */
export class InvalidSectorPermissionsError extends Error {}
export class SectorScopeNotFoundError extends Error {}
export class ActiveProfileUnavailableError extends Error {}
export class LastAdministratorError extends Error {}
export class InvalidMemberCpfError extends Error {}
export class MemberCpfAlreadyLinkedError extends Error {}
