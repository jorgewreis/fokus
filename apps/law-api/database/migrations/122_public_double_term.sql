-- Prazo em dobro do ente público e do Ministério Público (Jorge, 31/12/2026, CPC, arts. 180 e 183). O modelo de tarefa diz que o prazo é de um deles,
-- e a tarefa guarda essa marca, como na migração 120. A dobra não fica gravada: vale enquanto a competência do processo seguir o CPC.
ALTER TABLE law_task_model_versions
  ADD COLUMN public_term BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE law_work_items
  ADD COLUMN deadline_public BOOLEAN NOT NULL DEFAULT FALSE;
