-- REI-841: motor de prazos. A política de suspensão vira dado do evento da Agenda (nulo: suspende quem fecha o expediente
-- inteiro). O modelo de tarefa escolhe a regra de contagem. A tarefa guarda a origem da contagem para ser recalculada
-- quando a Agenda muda. Sem origem gravada (tarefas antigas), o ajuste só leva o vencimento ao próximo dia em que o prazo corre.
ALTER TABLE law_unit_calendar_events
  ADD COLUMN suspends_deadlines BOOLEAN NULL AFTER coverage;

ALTER TABLE law_task_model_versions
  ADD COLUMN deadline_rule VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'CPP_798' AFTER maximum_days,
  ADD CONSTRAINT law_task_model_versions_deadline_rule_ck CHECK (deadline_rule IN ('CPP_798', 'CPC_219'));

ALTER TABLE law_work_items
  ADD COLUMN deadline_rule VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN deadline_started_at TIMESTAMP(3) NULL,
  ADD COLUMN deadline_days SMALLINT UNSIGNED NULL,
  ADD CONSTRAINT law_work_items_deadline_rule_ck CHECK (deadline_rule IS NULL OR deadline_rule IN ('CPP_798', 'CPC_219'));
