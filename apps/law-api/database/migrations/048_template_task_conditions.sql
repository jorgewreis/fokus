-- REI-662: uma tarefa condicional pode ter várias condições, cada uma com a resposta esperada (sim ou não) e a ligação "e" ou "ou" com a anterior.
-- Linhas antigas sem condições equivalem a uma condição: a pergunta de question_position com resposta sim.
CREATE TABLE IF NOT EXISTS law_expedition_template_task_conditions (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  template_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  version_number INT UNSIGNED NOT NULL,
  task_position SMALLINT UNSIGNED NOT NULL,
  position SMALLINT UNSIGNED NOT NULL,
  question_position SMALLINT UNSIGNED NOT NULL,
  expected_answer ENUM('yes', 'no') NOT NULL,
  join_with ENUM('and', 'or') NULL,
  PRIMARY KEY (organization_id, unit_id, space_id, template_id, version_number, task_position, position),
  CONSTRAINT law_expedition_template_task_conditions_task_fk FOREIGN KEY (organization_id, unit_id, space_id, template_id, version_number, task_position)
    REFERENCES law_expedition_template_version_tasks (organization_id, unit_id, space_id, template_id, version_number, position) ON DELETE RESTRICT,
  CONSTRAINT law_expedition_template_task_conditions_join_ck CHECK ((position = 1 AND join_with IS NULL) OR (position > 1 AND join_with IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
