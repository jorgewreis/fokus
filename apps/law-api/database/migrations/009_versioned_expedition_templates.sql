CREATE TABLE IF NOT EXISTS law_expedition_templates (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  template_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name VARCHAR(160) NOT NULL,
  status ENUM('active', 'archived') NOT NULL DEFAULT 'active',
  current_version_number INT UNSIGNED NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, template_id),
  KEY law_expedition_templates_status (organization_id, unit_id, space_id, status, name),
  CONSTRAINT law_expedition_templates_space_fk FOREIGN KEY (organization_id, unit_id, space_id)
    REFERENCES law_work_spaces (organization_id, unit_id, space_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_expedition_template_versions (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  template_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  version_number INT UNSIGNED NOT NULL,
  published_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  PRIMARY KEY (organization_id, unit_id, space_id, template_id, version_number),
  CONSTRAINT law_expedition_template_versions_template_fk FOREIGN KEY (organization_id, unit_id, space_id, template_id)
    REFERENCES law_expedition_templates (organization_id, unit_id, space_id, template_id) ON DELETE RESTRICT,
  CONSTRAINT law_expedition_template_versions_creator_fk FOREIGN KEY (created_by_issuer, created_by_subject, organization_id, unit_id)
    REFERENCES law_user_unit_assignments (issuer, subject, organization_id, unit_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_expedition_template_version_tasks (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  template_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  version_number INT UNSIGNED NOT NULL,
  position SMALLINT UNSIGNED NOT NULL,
  title VARCHAR(500) NOT NULL,
  due_in_days SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (organization_id, unit_id, space_id, template_id, version_number, position),
  CONSTRAINT law_expedition_template_version_tasks_version_fk FOREIGN KEY (organization_id, unit_id, space_id, template_id, version_number)
    REFERENCES law_expedition_template_versions (organization_id, unit_id, space_id, template_id, version_number) ON DELETE RESTRICT,
  CONSTRAINT law_expedition_template_version_tasks_days_ck CHECK (due_in_days BETWEEN 1 AND 3650)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

ALTER TABLE law_work_items
  ADD COLUMN source_template_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER process_id,
  ADD COLUMN source_template_version INT UNSIGNED NULL AFTER source_template_id,
  ADD CONSTRAINT law_work_items_template_source_shape_ck CHECK (
    (source_template_id IS NULL AND source_template_version IS NULL)
    OR (source_template_id IS NOT NULL AND source_template_version IS NOT NULL)
  ),
  ADD CONSTRAINT law_work_items_template_version_fk FOREIGN KEY (organization_id, unit_id, space_id, source_template_id, source_template_version)
    REFERENCES law_expedition_template_versions (organization_id, unit_id, space_id, template_id, version_number) ON DELETE RESTRICT;

CREATE TABLE IF NOT EXISTS law_expedition_task_snapshots (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  expedition_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  task_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  template_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  template_version_number INT UNSIGNED NOT NULL,
  template_position SMALLINT UNSIGNED NOT NULL,
  title VARCHAR(500) NOT NULL,
  due_in_days SMALLINT UNSIGNED NOT NULL,
  due_at DATETIME(3) NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, expedition_id, task_id, template_version_number),
  CONSTRAINT law_expedition_task_snapshots_expedition_fk FOREIGN KEY (organization_id, unit_id, space_id, expedition_id)
    REFERENCES law_work_items (organization_id, unit_id, space_id, work_item_id) ON DELETE RESTRICT,
  CONSTRAINT law_expedition_task_snapshots_task_fk FOREIGN KEY (organization_id, unit_id, space_id, task_id)
    REFERENCES law_work_items (organization_id, unit_id, space_id, work_item_id) ON DELETE RESTRICT,
  CONSTRAINT law_expedition_task_snapshots_template_version_fk FOREIGN KEY (organization_id, unit_id, space_id, template_id, template_version_number)
    REFERENCES law_expedition_template_versions (organization_id, unit_id, space_id, template_id, version_number) ON DELETE RESTRICT,
  CONSTRAINT law_expedition_task_snapshots_days_ck CHECK (due_in_days BETWEEN 1 AND 3650)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
