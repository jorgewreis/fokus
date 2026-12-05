ALTER TABLE law_user_unit_roles
  MODIFY COLUMN role_code ENUM('administrator', 'judge', 'lead', 'server') NOT NULL;

CREATE TABLE IF NOT EXISTS law_process_inclusions (
  inclusion_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  process_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  included_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  included_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  granted_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  granted_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  valid_from TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  valid_until TIMESTAMP(3) NULL,
  revoked_at TIMESTAMP(3) NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY law_process_inclusions_active (organization_id, unit_id, process_id, included_issuer, included_subject, revoked_at, valid_until),
  CONSTRAINT law_process_inclusions_process_fk FOREIGN KEY (organization_id, unit_id, process_id)
    REFERENCES law_processes (organization_id, unit_id, process_id) ON DELETE RESTRICT,
  CONSTRAINT law_process_inclusions_user_fk FOREIGN KEY (included_issuer, included_subject, organization_id, unit_id)
    REFERENCES law_user_unit_assignments (issuer, subject, organization_id, unit_id) ON DELETE RESTRICT,
  CONSTRAINT law_process_inclusions_grantor_fk FOREIGN KEY (granted_by_issuer, granted_by_subject, organization_id, unit_id)
    REFERENCES law_user_unit_assignments (issuer, subject, organization_id, unit_id) ON DELETE RESTRICT,
  CONSTRAINT law_process_inclusions_validity_ck CHECK (valid_until IS NULL OR valid_until > valid_from)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
