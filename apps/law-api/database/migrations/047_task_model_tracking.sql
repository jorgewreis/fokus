-- REI-662: acompanhamento das tarefas nascidas de um modelo de tarefa. Guarda a versão do modelo, a prioridade de origem, a etapa atual e a subida de prioridade por atraso.
CREATE TABLE IF NOT EXISTS law_task_model_tracking (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  task_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  model_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  model_version_number INT UNSIGNED NOT NULL,
  base_priority ENUM('low', 'medium', 'high', 'urgent', 'critical') NOT NULL,
  days_per_level TINYINT UNSIGNED NOT NULL,
  escalated_levels TINYINT UNSIGNED NOT NULL DEFAULT 0,
  stage_position SMALLINT UNSIGNED NULL,
  stage_entered_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, task_id),
  CONSTRAINT law_task_model_tracking_task_fk FOREIGN KEY (organization_id, unit_id, space_id, task_id)
    REFERENCES law_work_items (organization_id, unit_id, space_id, work_item_id) ON DELETE RESTRICT,
  CONSTRAINT law_task_model_tracking_version_fk FOREIGN KEY (organization_id, unit_id, space_id, model_id, model_version_number)
    REFERENCES law_task_model_versions (organization_id, unit_id, space_id, model_id, version_number) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Histórico das mudanças de prioridade feitas pelo sistema. Não usa a trilha de auditoria porque a rotina não tem ator.
CREATE TABLE IF NOT EXISTS law_task_priority_history (
  event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  task_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  from_priority ENUM('low', 'medium', 'high', 'urgent', 'critical') NOT NULL,
  to_priority ENUM('low', 'medium', 'high', 'urgent', 'critical') NOT NULL,
  overdue_days INT UNSIGNED NOT NULL,
  reason VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  occurred_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY law_task_priority_history_task (organization_id, unit_id, space_id, task_id, occurred_at),
  CONSTRAINT law_task_priority_history_task_fk FOREIGN KEY (organization_id, unit_id, space_id, task_id)
    REFERENCES law_work_items (organization_id, unit_id, space_id, work_item_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
