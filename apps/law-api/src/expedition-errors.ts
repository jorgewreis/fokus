/** Erros de domínio das expedições, separados do serviço para o arquivo principal ficar menor (REI-777). */
export class ExpeditionWorkspaceNotFoundError extends Error {}
export class ExpeditionCatalogConflictError extends Error {
  /** `repairable`: falta peça do catálogo inicial que initializeCatalog recria; fluxo divergente não se conserta sozinho. */
  constructor(readonly reason = 'unspecified', readonly repairable = false) { super(reason); }
}
export class ExpeditionAssigneeRequiredError extends TypeError {}
export class ExpeditionCustomFieldError extends TypeError {}
export class ExpeditionProcessNotFoundError extends Error {}
export class ExpeditionAssigneeNotFoundError extends Error {}
export class ExpeditionInvalidStateError extends Error {}
/** A sequência já chegou à tarefa que depende da resposta. */
export class ExpeditionAnswerLockedError extends Error {}
export class ExpeditionRuleLimitError extends Error {}
export class ExpeditionTemplateChangedError extends Error {}
export class ExpeditionItemNotFoundError extends Error {}
export class ExpeditionTemplateNotFoundError extends Error {}
export class ExpeditionTemplateConflictError extends Error {}
export class ExpeditionTemplateInUseError extends Error {}
export class ExpeditionClosedError extends Error {}
export class ExpeditionChangeNotAllowedError extends Error {}
export class SignatureRequiredError extends Error {}
export class SignatureNotFoundError extends Error {}
export class SignatureClosedError extends Error {}
