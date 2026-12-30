-- Contagem conforme a competência do processo (Jorge, 29/12/2026): o modelo de tarefa pode deixar a regra para o processo decidir.
-- Os modelos atuais ficam como estão. A tarefa e o plano da expedição continuam a guardar a regra concreta, resolvida na criação.
ALTER TABLE law_task_model_versions
  DROP CHECK law_task_model_versions_deadline_rule_ck,
  ADD CONSTRAINT law_task_model_versions_deadline_rule_ck CHECK (deadline_rule IN ('CPP_798', 'CPC_219', 'COMPETENCE'));
