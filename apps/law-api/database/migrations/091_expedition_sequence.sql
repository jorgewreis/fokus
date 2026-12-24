-- Expedições em sequência (23/12/2026): a tarefa só nasce quando a anterior é concluída, as perguntas do modelo aceitam opções
-- escritas à mão e o modelo pode ficar em rascunho. Aditiva. As expedições abertas não têm plano e continuam como nasceram.
ALTER TABLE law_expedition_template_version_tasks
  ADD COLUMN starts_with_previous BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE law_expedition_template_versions
  ADD COLUMN minimum_priority ENUM('low', 'medium', 'high', 'urgent', 'critical') NULL,
  ADD COLUMN overdue_days_per_level SMALLINT UNSIGNED NULL;

-- Opção, a partir de 1, que satisfaz a condição. Nula nas versões antigas, em que vale expected_answer (sim = 1, não = 2).
ALTER TABLE law_expedition_template_task_conditions
  ADD COLUMN expected_option SMALLINT UNSIGNED NULL;

-- Pergunta sem linhas aqui é de sim ou não.
CREATE TABLE IF NOT EXISTS law_expedition_template_question_options (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  template_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  version_number INT UNSIGNED NOT NULL,
  question_position SMALLINT UNSIGNED NOT NULL,
  position SMALLINT UNSIGNED NOT NULL,
  label VARCHAR(80) NOT NULL,
  PRIMARY KEY (organization_id, unit_id, space_id, template_id, version_number, question_position, position),
  CONSTRAINT law_expedition_template_question_options_question_fk FOREIGN KEY (organization_id, unit_id, space_id, template_id, version_number, question_position)
    REFERENCES law_expedition_template_version_questions (organization_id, unit_id, space_id, template_id, version_number, position) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Plano da expedição: todas as tarefas que entram, na ordem. task_id é nulo até a tarefa ser liberada.
CREATE TABLE IF NOT EXISTS law_expedition_plan_tasks (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  expedition_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  position SMALLINT UNSIGNED NOT NULL,
  step SMALLINT UNSIGNED NOT NULL,
  title VARCHAR(500) NOT NULL,
  due_in_days INT UNSIGNED NOT NULL,
  deadline_rule VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL,
  task_model_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  allocation_mode VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL,
  task_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  PRIMARY KEY (organization_id, unit_id, space_id, expedition_id, position),
  KEY law_expedition_plan_tasks_task (organization_id, unit_id, space_id, task_id),
  CONSTRAINT law_expedition_plan_tasks_expedition_fk FOREIGN KEY (organization_id, unit_id, space_id, expedition_id)
    REFERENCES law_work_items (organization_id, unit_id, space_id, work_item_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Respostas às perguntas do modelo, pela opção escolhida.
CREATE TABLE IF NOT EXISTS law_expedition_answers (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  expedition_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  question_position SMALLINT UNSIGNED NOT NULL,
  option_position SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (organization_id, unit_id, space_id, expedition_id, question_position),
  CONSTRAINT law_expedition_answers_expedition_fk FOREIGN KEY (organization_id, unit_id, space_id, expedition_id)
    REFERENCES law_work_items (organization_id, unit_id, space_id, work_item_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Rascunho de um modelo novo (template_id nulo) ou da próxima versão de um publicado. Só vale depois de publicado.
CREATE TABLE IF NOT EXISTS law_expedition_template_drafts (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  draft_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  template_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  content JSON NOT NULL,
  updated_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  updated_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, draft_id),
  UNIQUE KEY law_expedition_template_drafts_template (organization_id, unit_id, space_id, template_id),
  CONSTRAINT law_expedition_template_drafts_space_fk FOREIGN KEY (organization_id, unit_id, space_id)
    REFERENCES law_work_spaces (organization_id, unit_id, space_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
