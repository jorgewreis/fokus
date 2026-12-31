-- Prazo em dobro da Defensoria Pública (Jorge, 31/12/2026, CPC, art. 186, e LC 80/1994, arts. 44, I, 89, I, e 128, I). O modelo de tarefa diz
-- que o prazo é da defesa, e a tarefa guarda essa marca. A dobra não fica gravada: vale enquanto o processo tiver Defensor público.
ALTER TABLE law_task_model_versions
  ADD COLUMN defense_term BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE law_work_items
  ADD COLUMN deadline_defense BOOLEAN NOT NULL DEFAULT FALSE;
