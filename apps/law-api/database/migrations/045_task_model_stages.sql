-- REI-662: etapas do modelo de tarefa. Cada versão tem uma lista ordenada de etapas com tempo máximo e quem é avisado. Concluída é sempre a última etapa e Cancelada fica sempre disponível, por isso nenhuma das duas é gravada aqui.
CREATE TABLE IF NOT EXISTS law_task_model_stages (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  model_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  version_number INT UNSIGNED NOT NULL,
  position SMALLINT UNSIGNED NOT NULL,
  name VARCHAR(80) NOT NULL,
  maximum_days SMALLINT UNSIGNED NOT NULL,
  notify VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (organization_id, unit_id, space_id, model_id, version_number, position),
  CONSTRAINT law_task_model_stages_version_fk FOREIGN KEY (organization_id, unit_id, space_id, model_id, version_number)
    REFERENCES law_task_model_versions (organization_id, unit_id, space_id, model_id, version_number) ON DELETE RESTRICT,
  CONSTRAINT law_task_model_stages_days_ck CHECK (maximum_days BETWEEN 1 AND 3650),
  CONSTRAINT law_task_model_stages_notify_ck CHECK (notify IN ('assignee', 'lead', 'both', 'nobody'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
