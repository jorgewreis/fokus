-- REI-671. Política de autoalocação quando a tarefa já tem responsável.
-- Sem o flag, self_claim continua só em vaga (assignee_subject IS NULL).
ALTER TABLE law_work_items
  ADD COLUMN allow_self_claim_when_allocated BOOLEAN NOT NULL DEFAULT FALSE
    AFTER assignment_pending;
