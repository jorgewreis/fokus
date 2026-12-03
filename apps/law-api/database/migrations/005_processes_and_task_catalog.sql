CREATE TABLE IF NOT EXISTS law_processes (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  process_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  cnj_digits CHAR(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  defendant_name VARCHAR(255) NOT NULL,
  confidentiality_level TINYINT UNSIGNED NOT NULL,
  created_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, process_id),
  UNIQUE KEY law_processes_cnj (organization_id, unit_id, cnj_digits),
  KEY law_processes_confidentiality (organization_id, unit_id, confidentiality_level, process_id),
  CONSTRAINT law_processes_unit_fk FOREIGN KEY (organization_id, unit_id)
    REFERENCES law_units (organization_id, unit_id) ON DELETE RESTRICT,
  CONSTRAINT law_processes_creator_fk FOREIGN KEY (created_by_issuer, created_by_subject, organization_id, unit_id)
    REFERENCES law_user_unit_assignments (issuer, subject, organization_id, unit_id) ON DELETE RESTRICT,
  CONSTRAINT law_processes_cnj_digits_ck CHECK (cnj_digits REGEXP '^[0-9]{20}$'),
  CONSTRAINT law_processes_confidentiality_ck CHECK (confidentiality_level BETWEEN 0 AND 5)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

ALTER TABLE law_work_item_types
  ADD COLUMN default_assignment_mode ENUM('manual', 'rule', 'lottery', 'self_claim') NOT NULL DEFAULT 'manual'
    AFTER requires_due_date;
