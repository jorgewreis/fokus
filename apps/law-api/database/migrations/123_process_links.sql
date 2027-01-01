-- Processos ligados (Jorge, 31/12/2026). Só tabela nova. Cada linha liga o processo de onde os dados vieram ao que os recebeu.
-- succession: a fase seguinte com outro número (flagrante, inquérito, ação penal).
-- severance: o desmembramento (CPP, art. 80), em que os dois processos seguem.
-- support: o que só empresta dados e continua ativo (medida protetiva).
-- As pessoas, a prisão e os crimes ficam nas tabelas deles.
CREATE TABLE IF NOT EXISTS law_process_links (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  link_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  source_process_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  target_process_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  kind VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  reason VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, link_id),
  UNIQUE KEY law_process_links_pair (organization_id, unit_id, source_process_id, target_process_id),
  KEY law_process_links_target (organization_id, unit_id, target_process_id),
  CONSTRAINT law_process_links_kind_ck CHECK (kind IN ('succession', 'severance', 'support')),
  CONSTRAINT law_process_links_pair_ck CHECK (source_process_id <> target_process_id),
  CONSTRAINT law_process_links_source_fk FOREIGN KEY (organization_id, unit_id, source_process_id)
    REFERENCES law_processes (organization_id, unit_id, process_id) ON DELETE RESTRICT,
  CONSTRAINT law_process_links_target_fk FOREIGN KEY (organization_id, unit_id, target_process_id)
    REFERENCES law_processes (organization_id, unit_id, process_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
