/** Por que a conclusão não gerou o número do documento. */
export const numberRefusals: Record<string, string> = {
  number_sector_required: 'ela gera número de documento; conclua uma por vez, escolhendo o setor',
  number_sector_missing: 'ela gera número de documento e você não está em nenhum setor',
  sector_not_found: 'o setor escolhido não está mais ativo',
};

/** Why the server would not put a task in the signature stage, or take it out of it. */
export const signatureRefusals: Record<string, string> = {
  signature_required: 'a conclusão é dada por quem assina, na lista de assinaturas',
  signature_signer_missing: 'defina quem assina na lista de assinaturas',
  signature_system_missing: 'informe o sistema de assinatura na lista de assinaturas',
  invalid_signer: 'quem foi indicado para assinar não é magistrada ativa da unidade',
  signer_without_access: 'quem assina não tem acesso a este processo',
};
