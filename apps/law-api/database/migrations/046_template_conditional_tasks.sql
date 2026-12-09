-- REI-662: tarefas do modelo de expedição Sempre, Opcional ou Condicional, e as perguntas de sim ou não do modelo. Condicional aponta para uma pergunta pela posição.
ALTER TABLE law_expedition_template_version_tasks
  ADD COLUMN entry_mode ENUM('always', 'optional', 'conditional') NOT NULL DEFAULT 'always' AFTER due_in_days,
  ADD COLUMN question_position SMALLINT UNSIGNED NULL AFTER entry_mode;

CREATE TABLE IF NOT EXISTS law_expedition_template_version_questions (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  template_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  version_number INT UNSIGNED NOT NULL,
  position SMALLINT UNSIGNED NOT NULL,
  question_text VARCHAR(200) NOT NULL,
  PRIMARY KEY (organization_id, unit_id, space_id, template_id, version_number, position),
  CONSTRAINT law_expedition_template_version_questions_version_fk FOREIGN KEY (organization_id, unit_id, space_id, template_id, version_number)
    REFERENCES law_expedition_template_versions (organization_id, unit_id, space_id, template_id, version_number) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
