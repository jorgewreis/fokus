-- REI-839: contexto da requisição em cada evento de auditoria e arquivamento que nunca altera o registro.
-- request_id é o reqId do log da API, client_ip guarda só a parte de rede e user_agent só navegador e sistema.
ALTER TABLE law_audit_events
  ADD COLUMN request_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN client_ip VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN user_agent VARCHAR(120) NULL,
  ADD KEY law_audit_events_request (request_id);

-- Cópia fria dos eventos que passaram da janela da tela. Arquivar é copiar: o evento segue em law_audit_events, que não
-- aceita UPDATE nem DELETE. Sem chave estrangeira, para a cópia sobreviver a mudanças nas lotações.
CREATE TABLE IF NOT EXISTS law_audit_events_archive (
  event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  actor_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  actor_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  action_code VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  resource_type VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  resource_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  event_data JSON NOT NULL,
  occurred_at TIMESTAMP(3) NOT NULL,
  request_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  client_ip VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  user_agent VARCHAR(120) NULL,
  retention_category VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  retain_until DATE NOT NULL,
  archived_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY law_audit_events_archive_unit_time (organization_id, unit_id, occurred_at),
  KEY law_audit_events_archive_retention (retention_category, retain_until)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TRIGGER law_audit_events_archive_no_update BEFORE UPDATE ON law_audit_events_archive
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'law_audit_events_archive is append-only';

CREATE TRIGGER law_audit_events_archive_no_delete BEFORE DELETE ON law_audit_events_archive
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'law_audit_events_archive is append-only';

-- Uma linha por execução do job de arquivamento: até onde copiou e quantos eventos.
CREATE TABLE IF NOT EXISTS law_audit_archive_runs (
  run_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  archived_before TIMESTAMP(3) NOT NULL,
  events INT UNSIGNED NOT NULL,
  started_at TIMESTAMP(3) NOT NULL,
  finished_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY law_audit_archive_runs_finished (finished_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
