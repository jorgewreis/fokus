-- REI-527. Notices are derived from the current state of the work, only what each user already read is stored.
CREATE TABLE IF NOT EXISTS law_notification_reads (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  notification_key VARCHAR(190) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  read_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, subject, issuer, notification_key),
  CONSTRAINT law_notification_reads_space_fk FOREIGN KEY (organization_id, unit_id, space_id)
    REFERENCES law_work_spaces (organization_id, unit_id, space_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
