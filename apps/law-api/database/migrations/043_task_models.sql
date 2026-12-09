-- REI-662: modelo de tarefa versionado. Pontuação, prioridade mínima, prazo máximo e regras de alocação ficam aqui e nunca na criação da expedição.
CREATE TABLE IF NOT EXISTS law_task_models (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  model_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name VARCHAR(160) NOT NULL,
  status ENUM('active', 'archived', 'pending_review') NOT NULL DEFAULT 'active',
  current_version_number INT UNSIGNED NOT NULL,
  source_template_title VARCHAR(500) NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, model_id),
  UNIQUE KEY law_task_models_source (organization_id, unit_id, space_id, source_template_title),
  KEY law_task_models_status (organization_id, unit_id, space_id, status, name),
  CONSTRAINT law_task_models_space_fk FOREIGN KEY (organization_id, unit_id, space_id)
    REFERENCES law_work_spaces (organization_id, unit_id, space_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_task_model_versions (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  model_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  version_number INT UNSIGNED NOT NULL,
  points TINYINT UNSIGNED NOT NULL,
  minimum_priority ENUM('low', 'medium', 'high', 'urgent', 'critical') NOT NULL,
  maximum_days SMALLINT UNSIGNED NOT NULL,
  overdue_days_per_level TINYINT UNSIGNED NOT NULL DEFAULT 5,
  published_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  PRIMARY KEY (organization_id, unit_id, space_id, model_id, version_number),
  CONSTRAINT law_task_model_versions_model_fk FOREIGN KEY (organization_id, unit_id, space_id, model_id)
    REFERENCES law_task_models (organization_id, unit_id, space_id, model_id) ON DELETE RESTRICT,
  CONSTRAINT law_task_model_versions_creator_fk FOREIGN KEY (created_by_issuer, created_by_subject, organization_id, unit_id)
    REFERENCES law_user_unit_assignments (issuer, subject, organization_id, unit_id) ON DELETE RESTRICT,
  CONSTRAINT law_task_model_versions_points_ck CHECK (points BETWEEN 1 AND 5),
  CONSTRAINT law_task_model_versions_days_ck CHECK (maximum_days BETWEEN 1 AND 3650),
  CONSTRAINT law_task_model_versions_escalation_ck CHECK (overdue_days_per_level BETWEEN 1 AND 90)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_task_model_allocation_rules (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  model_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  version_number INT UNSIGNED NOT NULL,
  position SMALLINT UNSIGNED NOT NULL,
  criterion VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  assignee_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NULL,
  assignee_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  role_code VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL,
  conditions_json JSON NOT NULL,
  PRIMARY KEY (organization_id, unit_id, space_id, model_id, version_number, position),
  CONSTRAINT law_task_model_rules_version_fk FOREIGN KEY (organization_id, unit_id, space_id, model_id, version_number)
    REFERENCES law_task_model_versions (organization_id, unit_id, space_id, model_id, version_number) ON DELETE RESTRICT,
  CONSTRAINT law_task_model_rules_assignee_fk FOREIGN KEY (assignee_issuer, assignee_subject, organization_id, unit_id)
    REFERENCES law_user_unit_assignments (issuer, subject, organization_id, unit_id) ON DELETE RESTRICT,
  CONSTRAINT law_task_model_rules_shape_ck CHECK (
    (criterion = 'user' AND assignee_issuer IS NOT NULL AND assignee_subject IS NOT NULL AND role_code IS NULL)
    OR (criterion = 'role' AND role_code IN ('lead', 'server') AND assignee_issuer IS NULL AND assignee_subject IS NULL)
    OR (criterion = 'least_loaded' AND assignee_issuer IS NULL AND assignee_subject IS NULL AND (role_code IS NULL OR role_code IN ('lead', 'server')))
  ),
  CONSTRAINT law_task_model_rules_conditions_ck CHECK (JSON_TYPE(conditions_json) = 'OBJECT')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
