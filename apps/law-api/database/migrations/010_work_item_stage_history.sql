CREATE TABLE IF NOT EXISTS law_work_item_stage_history (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  work_item_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  workflow_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  from_state_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  to_state_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  actor_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  actor_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  occurred_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, event_id),
  KEY law_work_item_stage_history_item (organization_id, unit_id, space_id, work_item_id, occurred_at, event_id),
  CONSTRAINT law_work_item_stage_history_item_fk FOREIGN KEY (organization_id, unit_id, space_id, work_item_id)
    REFERENCES law_work_items (organization_id, unit_id, space_id, work_item_id) ON DELETE RESTRICT,
  CONSTRAINT law_work_item_stage_history_workflow_fk FOREIGN KEY (organization_id, unit_id, space_id, workflow_id)
    REFERENCES law_workflows (organization_id, unit_id, space_id, workflow_id) ON DELETE RESTRICT,
  CONSTRAINT law_work_item_stage_history_from_fk FOREIGN KEY (organization_id, unit_id, space_id, workflow_id, from_state_id)
    REFERENCES law_workflow_states (organization_id, unit_id, space_id, workflow_id, state_id) ON DELETE RESTRICT,
  CONSTRAINT law_work_item_stage_history_to_fk FOREIGN KEY (organization_id, unit_id, space_id, workflow_id, to_state_id)
    REFERENCES law_workflow_states (organization_id, unit_id, space_id, workflow_id, state_id) ON DELETE RESTRICT,
  CONSTRAINT law_work_item_stage_history_actor_fk FOREIGN KEY (actor_issuer, actor_subject, organization_id, unit_id)
    REFERENCES law_user_unit_assignments (issuer, subject, organization_id, unit_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
