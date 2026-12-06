-- REI-520: destinatários e histórico de cumprimento das expedições (registros gerenciais, sem documento processual).
CREATE TABLE IF NOT EXISTS law_expedition_recipients (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  expedition_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  recipient_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name VARCHAR(200) NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, recipient_id),
  KEY law_expedition_recipients_expedition (organization_id, unit_id, space_id, expedition_id, name),
  CONSTRAINT law_expedition_recipients_expedition_fk FOREIGN KEY (organization_id, unit_id, space_id, expedition_id)
    REFERENCES law_work_items (organization_id, unit_id, space_id, work_item_id) ON DELETE RESTRICT,
  CONSTRAINT law_expedition_recipients_name_ck CHECK (CHAR_LENGTH(name) BETWEEN 1 AND 200)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_expedition_compliance_events (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  sequence_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  expedition_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  recipient_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  kind ENUM('attempt', 'return', 'partial', 'complied', 'not_complied', 'closure') NOT NULL,
  occurred_at DATETIME(3) NOT NULL,
  reason VARCHAR(500) NULL,
  observation VARCHAR(2000) NULL,
  actor_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  actor_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, event_id),
  UNIQUE KEY law_expedition_compliance_events_sequence (sequence_id),
  KEY law_expedition_compliance_events_timeline (organization_id, unit_id, space_id, expedition_id, occurred_at, event_id),
  KEY law_expedition_compliance_events_recipient (organization_id, unit_id, space_id, recipient_id, occurred_at, event_id),
  CONSTRAINT law_expedition_compliance_events_expedition_fk FOREIGN KEY (organization_id, unit_id, space_id, expedition_id)
    REFERENCES law_work_items (organization_id, unit_id, space_id, work_item_id) ON DELETE RESTRICT,
  CONSTRAINT law_expedition_compliance_events_recipient_fk FOREIGN KEY (organization_id, unit_id, space_id, recipient_id)
    REFERENCES law_expedition_recipients (organization_id, unit_id, space_id, recipient_id) ON DELETE RESTRICT,
  CONSTRAINT law_expedition_compliance_events_shape_ck CHECK ((kind = 'closure') = (recipient_id IS NULL)),
  CONSTRAINT law_expedition_compliance_events_reason_ck CHECK (reason IS NULL OR CHAR_LENGTH(reason) BETWEEN 1 AND 500),
  CONSTRAINT law_expedition_compliance_events_observation_ck CHECK (observation IS NULL OR CHAR_LENGTH(observation) BETWEEN 1 AND 2000)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
