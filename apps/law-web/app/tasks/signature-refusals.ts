/** Por que a conclusão não gerou o número do documento. */
export const numberRefusals: Record<string, string> = {
  number_sector_required: 'ela gera número de documento; conclua uma por vez, escolhendo o setor',
  number_sector_missing: 'ela gera número de documento e você não está em nenhum setor',
  sector_not_found: 'o setor escolhido não está mais ativo',
};

/** Por que a conclusão não incluiu na lista de controle. */
export const controlEntryRefusals: Record<string, string> = {
  control_entry_required: 'ela inclui pessoas em uma lista de controle; conclua uma por vez, dizendo quem entra',
  control_entry_forbidden: 'seu perfil não consulta pessoas e não pode incluir na lista de controle',
  control_list_archived: 'a lista de controle foi arquivada; atualize a página',
  person_not_in_process: 'uma das pessoas não está mais vinculada ao processo',
  invalid_control_record: 'a data-base ou os dados da lista de controle não são válidos',
};

/** Por que a tarefa de revisão não foi concluída. */
export const controlReviewRefusals: Record<string, string> = {
  control_review_required: 'ela é a revisão de uma lista de controle; conclua uma por vez, registrando a decisão',
  control_review_changed: 'a decisão acabou de ser registrada por outra pessoa; feche e conclua de novo',
  control_review_forbidden: 'seu perfil não pode registrar a decisão da revisão',
  invalid_custody_date: 'a data da decisão não cabe nesta prisão',
};

/** Why the server would not put a task in the signature stage, or take it out of it. */
export const signatureRefusals: Record<string, string> = {
  signature_required: 'a conclusão é dada por quem assina, na lista de assinaturas',
  invalid_signer: 'quem foi indicado para assinar não é magistrada ativa da unidade',
};
