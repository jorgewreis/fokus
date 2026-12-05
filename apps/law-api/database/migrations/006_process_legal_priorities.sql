ALTER TABLE law_processes
  ADD COLUMN class_name VARCHAR(255) NULL AFTER confidentiality_level;

CREATE TABLE IF NOT EXISTS law_process_subjects (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  process_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  position TINYINT UNSIGNED NOT NULL,
  subject_name VARCHAR(255) NOT NULL,
  PRIMARY KEY (organization_id, unit_id, process_id, position),
  CONSTRAINT law_process_subjects_process_fk FOREIGN KEY (organization_id, unit_id, process_id)
    REFERENCES law_processes (organization_id, unit_id, process_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_process_legal_priorities (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  process_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  priority_code VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (organization_id, unit_id, process_id, priority_code),
  CONSTRAINT law_process_legal_priorities_process_fk FOREIGN KEY (organization_id, unit_id, process_id)
    REFERENCES law_processes (organization_id, unit_id, process_id) ON DELETE RESTRICT,
  CONSTRAINT law_process_legal_priorities_code_ck CHECK (priority_code IN
    ('child_or_adolescent', 'person_with_disability', 'elderly', 'detained_defendant', 'domestic_violence'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_legal_priority_weights (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  priority_code VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  weight SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (organization_id, unit_id, priority_code),
  CONSTRAINT law_legal_priority_weights_unit_fk FOREIGN KEY (organization_id, unit_id)
    REFERENCES law_units (organization_id, unit_id) ON DELETE RESTRICT,
  CONSTRAINT law_legal_priority_weights_code_ck CHECK (priority_code IN
    ('child_or_adolescent', 'person_with_disability', 'elderly', 'detained_defendant', 'domestic_violence'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
