-- REI-662: o Law não terá anexos nem juntada de arquivos, por decisão do Jorge (10/12/2026). A exigência de comprovante por etapa (migração 055) deixa de existir.
ALTER TABLE law_task_model_stages
  DROP CHECK law_task_model_stages_proof_ck,
  DROP COLUMN requires_proof;
