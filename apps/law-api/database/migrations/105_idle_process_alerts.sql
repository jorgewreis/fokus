-- Processos parados (Jorge, 28/12/2026). Duas tabelas novas, sem mudar nenhuma existente.
-- Prazos dos alertas que a unidade alterou. Sem linha, vale o padrão do contrato (LAW_ALERT_LIMITS).
CREATE TABLE IF NOT EXISTS law_unit_alert_limits (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  limit_code VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  days SMALLINT UNSIGNED NOT NULL,
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, limit_code),
  CONSTRAINT law_unit_alert_limits_unit_fk FOREIGN KEY (organization_id, unit_id) REFERENCES law_units (organization_id, unit_id) ON DELETE RESTRICT,
  CONSTRAINT law_unit_alert_limits_days_ck CHECK (days BETWEEN 1 AND 3650)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Último despacho, decisão ou sentença registrado pela unidade. Serve ao processo sigiloso, que não vai à fonte externa,
-- e ao ato que ela ainda não publicou. O histórico fica na auditoria.
CREATE TABLE IF NOT EXISTS law_process_judicial_acts (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  process_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  acted_on DATE NOT NULL,
  act_kind VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  recorded_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  recorded_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, process_id),
  CONSTRAINT law_process_judicial_acts_process_fk FOREIGN KEY (organization_id, unit_id, process_id) REFERENCES law_processes (organization_id, unit_id, process_id) ON DELETE RESTRICT,
  CONSTRAINT law_process_judicial_acts_kind_ck CHECK (act_kind IN ('order', 'decision', 'judgment'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
