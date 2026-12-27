-- Listas de controle (Jorge, 26/12/2026): cada unidade cria as suas, em Expedições. A lista de origem "custody" (Réus presos) não tem
-- registros próprios, porque mostra as prisões ativas de law_person_custodies. As demais guardam um registro por pessoa e processo.
CREATE TABLE IF NOT EXISTS law_control_lists (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  list_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name VARCHAR(80) NOT NULL,
  description VARCHAR(300) NULL,
  source VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  review_days SMALLINT UNSIGNED NULL,
  alert_days SMALLINT UNSIGNED NULL,
  columns_config JSON NOT NULL,
  close_reasons JSON NOT NULL,
  archived_at TIMESTAMP(3) NULL,
  active_custody TINYINT GENERATED ALWAYS AS (IF(source = 'custody' AND archived_at IS NULL, 1, NULL)) STORED,
  created_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, list_id),
  UNIQUE KEY law_control_lists_name (organization_id, unit_id, name),
  UNIQUE KEY law_control_lists_custody (organization_id, unit_id, active_custody),
  CONSTRAINT law_control_lists_unit_fk FOREIGN KEY (organization_id, unit_id)
    REFERENCES law_units (organization_id, unit_id) ON DELETE RESTRICT,
  CONSTRAINT law_control_lists_source_ck CHECK (source IN ('manual', 'custody')),
  CONSTRAINT law_control_lists_days_ck CHECK ((review_days IS NULL OR review_days BETWEEN 1 AND 3650) AND (alert_days IS NULL OR alert_days BETWEEN 0 AND 365))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_control_list_records (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  record_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  list_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  process_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  person_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  base_on DATE NOT NULL,
  next_review_on DATE NULL,
  entry_reason VARCHAR(200) NOT NULL,
  field_values JSON NOT NULL,
  closed_on DATE NULL,
  close_reason VARCHAR(80) NULL,
  -- Um registro ativo por pessoa e processo em cada lista.
  active_key VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin GENERATED ALWAYS AS (IF(closed_on IS NULL, CONCAT(process_id, ':', person_id), NULL)) STORED,
  created_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, record_id),
  UNIQUE KEY law_control_list_records_active (organization_id, unit_id, list_id, active_key),
  KEY law_control_list_records_review (organization_id, unit_id, list_id, closed_on, next_review_on),
  KEY law_control_list_records_process (organization_id, unit_id, process_id),
  KEY law_control_list_records_person (organization_id, unit_id, person_id),
  CONSTRAINT law_control_list_records_list_fk FOREIGN KEY (organization_id, unit_id, list_id)
    REFERENCES law_control_lists (organization_id, unit_id, list_id) ON DELETE RESTRICT,
  CONSTRAINT law_control_list_records_process_fk FOREIGN KEY (organization_id, unit_id, process_id)
    REFERENCES law_processes (organization_id, unit_id, process_id) ON DELETE RESTRICT,
  CONSTRAINT law_control_list_records_person_fk FOREIGN KEY (organization_id, unit_id, person_id)
    REFERENCES law_people (organization_id, unit_id, person_id) ON DELETE RESTRICT,
  CONSTRAINT law_control_list_records_close_ck CHECK ((closed_on IS NULL) = (close_reason IS NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- O que mudou em cada registro, para a tela. A auditoria guarda a ação e os ids, sem estes valores.
CREATE TABLE IF NOT EXISTS law_control_list_history (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  record_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  action VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  changes JSON NOT NULL,
  actor_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  actor_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  occurred_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, event_id),
  KEY law_control_list_history_record (organization_id, unit_id, record_id, occurred_at),
  CONSTRAINT law_control_list_history_record_fk FOREIGN KEY (organization_id, unit_id, record_id)
    REFERENCES law_control_list_records (organization_id, unit_id, record_id) ON DELETE RESTRICT,
  CONSTRAINT law_control_list_history_action_ck CHECK (action IN ('included', 'updated', 'closed'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
