CREATE TABLE IF NOT EXISTS law_allocation_rules (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  rule_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  item_type_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  criterion VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  assignee_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NULL,
  assignee_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  role_code VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  active_item_type_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin
    GENERATED ALWAYS AS (IF(active, item_type_id, NULL)) VIRTUAL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, rule_id),
  UNIQUE KEY law_allocation_rules_active_type (organization_id, unit_id, space_id, active_item_type_id),
  KEY law_allocation_rules_type (organization_id, unit_id, space_id, item_type_id),
  KEY law_allocation_rules_assignee (assignee_issuer, assignee_subject, organization_id, unit_id),
  CONSTRAINT law_allocation_rules_space_fk FOREIGN KEY (organization_id, unit_id, space_id)
    REFERENCES law_work_spaces (organization_id, unit_id, space_id) ON DELETE RESTRICT,
  CONSTRAINT law_allocation_rules_assignee_fk FOREIGN KEY (assignee_issuer, assignee_subject, organization_id, unit_id)
    REFERENCES law_user_unit_assignments (issuer, subject, organization_id, unit_id) ON DELETE RESTRICT,
  CONSTRAINT law_allocation_rules_shape_ck CHECK (
    (criterion = 'user' AND assignee_issuer IS NOT NULL AND assignee_subject IS NOT NULL AND role_code IS NULL)
    OR (criterion = 'role' AND role_code IN ('lead', 'server') AND assignee_issuer IS NULL AND assignee_subject IS NULL)
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
