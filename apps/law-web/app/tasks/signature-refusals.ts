/** Why the server would not put a task in the signature stage, or take it out of it. */
export const signatureRefusals: Record<string, string> = {
  signature_required: 'a conclusão é dada por quem assina, na lista de assinaturas',
  signature_signer_missing: 'defina quem assina na lista de assinaturas',
  signature_system_missing: 'informe o sistema de assinatura na lista de assinaturas',
  invalid_signer: 'quem foi indicado para assinar não é magistrada ativa da unidade',
  signer_without_access: 'quem assina não tem acesso a este processo',
};
