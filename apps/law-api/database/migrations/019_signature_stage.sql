-- REI-538. Signature is a workflow stage. No document is received or stored, only who signs and in which system.
CREATE TABLE IF NOT EXISTS law_signature_settings (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  signer_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NULL,
  signer_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  system_name VARCHAR(120) NULL,
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id),
  CONSTRAINT law_signature_settings_space_fk FOREIGN KEY (organization_id, unit_id, space_id)
    REFERENCES law_work_spaces (organization_id, unit_id, space_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_signature_requests (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  signature_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  work_item_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  signer_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  signer_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  system_name VARCHAR(120) NOT NULL,
  status ENUM('pending', 'signed', 'withdrawn') NOT NULL DEFAULT 'pending',
  requested_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  requested_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  requested_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  closed_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NULL,
  closed_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  closed_at TIMESTAMP(3) NULL,
  PRIMARY KEY (organization_id, unit_id, space_id, signature_id),
  KEY law_signature_requests_signer (organization_id, unit_id, space_id, signer_subject, status),
  KEY law_signature_requests_item (organization_id, unit_id, space_id, work_item_id, status),
  CONSTRAINT law_signature_requests_space_fk FOREIGN KEY (organization_id, unit_id, space_id)
    REFERENCES law_work_spaces (organization_id, unit_id, space_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Spaces provisioned before this stage existed: open one position before the terminal stages.
UPDATE law_workflow_states AS state
  JOIN law_workflows AS workflow ON workflow.organization_id = state.organization_id AND workflow.unit_id = state.unit_id
    AND workflow.space_id = state.space_id AND workflow.workflow_id = state.workflow_id
  SET state.position = state.position + 1000
  WHERE workflow.code = 'ciclo-operacional' AND state.is_terminal = TRUE;

INSERT INTO law_workflow_states (organization_id, unit_id, space_id, workflow_id, state_id, code, name, category, position, is_terminal)
  SELECT workflow.organization_id, workflow.unit_id, workflow.space_id, workflow.workflow_id, UUID(),
    'awaiting_signature', 'Aguardando assinatura', 'active', MAX(state.position) + 1, FALSE
  FROM law_workflows AS workflow
  JOIN law_workflow_states AS state ON state.organization_id = workflow.organization_id AND state.unit_id = workflow.unit_id
    AND state.space_id = workflow.space_id AND state.workflow_id = workflow.workflow_id AND state.is_terminal = FALSE
  WHERE workflow.code = 'ciclo-operacional'
  GROUP BY workflow.organization_id, workflow.unit_id, workflow.space_id, workflow.workflow_id;

UPDATE law_workflow_states SET position = position - 999 WHERE position > 1000;

INSERT INTO law_workflow_transitions (organization_id, unit_id, space_id, workflow_id, transition_id, from_state_id, to_state_id, code, name)
  SELECT source.organization_id, source.unit_id, source.space_id, source.workflow_id, UUID(), source.state_id, target.state_id,
    route.code, route.name
  FROM (SELECT 'pending' AS from_code, 'awaiting_signature' AS to_code, 'request-signature-pending' AS code, 'Pedir assinatura' AS name
    UNION ALL SELECT 'in_progress', 'awaiting_signature', 'request-signature', 'Pedir assinatura'
    UNION ALL SELECT 'awaiting_signature', 'in_progress', 'return-signature', 'Devolver para ajuste'
    UNION ALL SELECT 'awaiting_signature', 'completed', 'sign', 'Dar baixa na assinatura'
    UNION ALL SELECT 'awaiting_signature', 'cancelled', 'cancel-signature', 'Cancelar') AS route
  JOIN law_workflows AS workflow ON workflow.code = 'ciclo-operacional'
  JOIN law_workflow_states AS source ON source.organization_id = workflow.organization_id AND source.unit_id = workflow.unit_id
    AND source.space_id = workflow.space_id AND source.workflow_id = workflow.workflow_id AND source.code = route.from_code
  JOIN law_workflow_states AS target ON target.organization_id = workflow.organization_id AND target.unit_id = workflow.unit_id
    AND target.space_id = workflow.space_id AND target.workflow_id = workflow.workflow_id AND target.code = route.to_code;
