-- Ficha 360 e integrações (REI-843). Só acrescenta (expand).
-- Histórico de cada sincronização da TPU: versão, contagens e erro, para a tela Sistema e Integrações.
CREATE TABLE IF NOT EXISTS law_cnj_sync_runs (
  run_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  kind VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  started_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  finished_at TIMESTAMP(3) NULL,
  status ENUM('running', 'ok', 'failed') NOT NULL DEFAULT 'running',
  items INT UNSIGNED NULL,
  deactivated INT UNSIGNED NULL,
  table_version VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  error_message VARCHAR(255) NULL,
  PRIMARY KEY (run_id),
  KEY law_cnj_sync_runs_kind (kind, started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Item que saiu da tabela na fonte fica inativo, com a data em que saiu, em vez de sumir.
ALTER TABLE law_cnj_table_items ADD COLUMN removed_at TIMESTAMP(3) NULL AFTER synced_at;

-- Nova consulta periódica: acha as consultas antigas sem varrer a tabela.
ALTER TABLE law_court_consultations ADD KEY law_court_consultations_refresh (status, consulted_at);
