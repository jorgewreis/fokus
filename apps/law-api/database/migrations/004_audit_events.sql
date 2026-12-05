CREATE TABLE IF NOT EXISTS law_audit_events (
  event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  actor_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  actor_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  action_code VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  resource_type VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  resource_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  event_data JSON NOT NULL,
  occurred_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY law_audit_events_unit_time (organization_id, unit_id, occurred_at, event_id),
  KEY law_audit_events_actor_time (actor_issuer, actor_subject, occurred_at),
  KEY law_audit_events_resource_time (organization_id, unit_id, resource_type, resource_id, occurred_at),
  CONSTRAINT law_audit_events_unit_fk FOREIGN KEY (organization_id, unit_id)
    REFERENCES law_units (organization_id, unit_id) ON DELETE RESTRICT,
  CONSTRAINT law_audit_events_actor_fk FOREIGN KEY (actor_issuer, actor_subject, organization_id, unit_id)
    REFERENCES law_user_unit_assignments (issuer, subject, organization_id, unit_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
