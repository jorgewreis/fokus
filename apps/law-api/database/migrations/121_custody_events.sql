-- Histórico da prisão (Jorge, 31/12/2026): flagrante, conversão, manutenção, transferência e demais decisões, uma linha para cada. Aditiva: a
-- prisão registrada antes ganha as linhas do início e da última decisão na primeira gravação. Até lá, a leitura as monta da própria prisão.
-- law_person_custodies continua com o tipo, o local e a base da revisão atuais, recalculados do histórico a cada mudança.
-- custody_type: tipo que passa a valer, quando a decisão o muda. restarts_review: a decisão reinicia o prazo da revisão periódica.
-- movement_key e movement_title: andamento do DataJud ligado à decisão. from_review: registrada pela tarefa de revisão.
CREATE TABLE IF NOT EXISTS law_person_custody_events (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  custody_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  kind VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  occurred_on DATE NOT NULL,
  custody_type VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL,
  facility VARCHAR(160) NULL,
  restarts_review BOOLEAN NOT NULL DEFAULT FALSE,
  movement_key VARCHAR(255) NULL,
  movement_title VARCHAR(200) NULL,
  note VARCHAR(200) NULL,
  from_review BOOLEAN NOT NULL DEFAULT FALSE,
  created_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, event_id),
  UNIQUE KEY law_person_custody_events_once (organization_id, unit_id, custody_id, kind, occurred_on),
  CONSTRAINT law_person_custody_events_custody_fk FOREIGN KEY (organization_id, unit_id, custody_id)
    REFERENCES law_person_custodies (organization_id, unit_id, custody_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
