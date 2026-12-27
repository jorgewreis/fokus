-- Relação em PDF das listas de controle e conferência da chefia (Jorge, 27/12/2026). Aditiva. Nada é enviado: a versão aprovada fica guardada.
-- report_config: destinatário, dia do preparo mensal e colunas que saem no PDF. Nulo quando a lista não gera relação.
ALTER TABLE law_control_lists
  ADD COLUMN report_config JSON NULL;

-- Data-base com que o registro entrou, gravada na primeira prorrogação. A relação do mês conta por ela, e não pela data que a prorrogação mudou.
ALTER TABLE law_control_list_records
  ADD COLUMN entered_base_on DATE NULL;
-- Registro já prorrogado: a data de entrada é a que a primeira prorrogação substituiu, guardada no histórico.
UPDATE law_control_list_records SET entered_base_on = (SELECT STR_TO_DATE(JSON_UNQUOTE(JSON_EXTRACT(h.changes, '$[0].before')), '%d/%m/%Y') FROM law_control_list_history AS h
  WHERE h.organization_id = law_control_list_records.organization_id AND h.unit_id = law_control_list_records.unit_id AND h.record_id = law_control_list_records.record_id AND h.action = 'renewed'
  ORDER BY h.occurred_at LIMIT 1);

-- Cada linha é uma versão da relação de um período. O arquivo é o conferido, byte a byte. A versão substituída ou devolvida perde o arquivo e mantém o resumo dele.
CREATE TABLE IF NOT EXISTS law_control_list_reports (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  report_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  list_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  period_from DATE NOT NULL,
  period_to DATE NOT NULL,
  version SMALLINT UNSIGNED NOT NULL,
  rectifies_version SMALLINT UNSIGNED NULL,
  status VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'pending',
  list_name VARCHAR(80) NOT NULL,
  recipient VARCHAR(120) NOT NULL,
  columns_snapshot JSON NOT NULL,
  record_count SMALLINT UNSIGNED NOT NULL,
  restricted_count SMALLINT UNSIGNED NOT NULL,
  content_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  pdf MEDIUMBLOB NULL,
  pdf_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  prepared_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  prepared_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  prepared_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  decided_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NULL,
  decided_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  decided_at TIMESTAMP(3) NULL,
  return_reason VARCHAR(300) NULL,
  PRIMARY KEY (organization_id, unit_id, report_id),
  UNIQUE KEY law_control_list_reports_version (organization_id, unit_id, list_id, period_from, period_to, version),
  KEY law_control_list_reports_status (status, prepared_at),
  CONSTRAINT law_control_list_reports_list_fk FOREIGN KEY (organization_id, unit_id, list_id)
    REFERENCES law_control_lists (organization_id, unit_id, list_id) ON DELETE RESTRICT,
  CONSTRAINT law_control_list_reports_period_ck CHECK (period_from <= period_to),
  CONSTRAINT law_control_list_reports_status_ck CHECK (status IN ('pending', 'returned', 'replaced', 'approved')),
  CONSTRAINT law_control_list_reports_file_ck CHECK (status NOT IN ('pending', 'approved') OR pdf IS NOT NULL),
  CONSTRAINT law_control_list_reports_decision_ck CHECK (status NOT IN ('returned', 'approved') OR decided_at IS NOT NULL)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
