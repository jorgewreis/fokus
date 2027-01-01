-- Prisão sem registro (Jorge, 01/01/2027). Só tabelas novas. A primeira guarda que alguém conferiu o andamento e não havia prisão ou soltura a registrar.
-- Uma linha por processo e tipo: o andamento seguinte tem outra chave, e o aviso volta.
CREATE TABLE IF NOT EXISTS law_custody_signal_reviews (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  process_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  signal_kind VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  movement_key VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  reviewed_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  reviewed_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  reviewed_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, process_id, signal_kind),
  CONSTRAINT law_custody_signal_reviews_kind_ck CHECK (signal_kind IN ('arrest', 'release')),
  CONSTRAINT law_custody_signal_reviews_process_fk FOREIGN KEY (organization_id, unit_id, process_id)
    REFERENCES law_processes (organization_id, unit_id, process_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- O último andamento já avisado de cada processo e tipo. O aviso diário sai quando há um que não está aqui.
CREATE TABLE IF NOT EXISTS law_custody_signal_notices (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  process_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  signal_kind VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  movement_key VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  noticed_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, process_id, signal_kind),
  CONSTRAINT law_custody_signal_notices_kind_ck CHECK (signal_kind IN ('arrest', 'release')),
  CONSTRAINT law_custody_signal_notices_process_fk FOREIGN KEY (organization_id, unit_id, process_id)
    REFERENCES law_processes (organization_id, unit_id, process_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
