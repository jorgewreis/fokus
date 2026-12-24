-- Numeração de documentos por setor (23/12/2026): concluir a tarefa que gera número emite o próximo do setor de quem conclui.
-- A contagem é por tipo de documento, setor e ano, e volta a 1 em 1º de janeiro. Aditiva.
CREATE TABLE IF NOT EXISTS law_document_types (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  type_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name VARCHAR(80) NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, type_id),
  UNIQUE KEY law_document_types_name (organization_id, unit_id, space_id, name),
  CONSTRAINT law_document_types_space_fk FOREIGN KEY (organization_id, unit_id, space_id)
    REFERENCES law_work_spaces (organization_id, unit_id, space_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_document_counters (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  type_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  sector_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  year SMALLINT UNSIGNED NOT NULL,
  last_number INT UNSIGNED NOT NULL,
  PRIMARY KEY (organization_id, unit_id, space_id, type_id, sector_id, year),
  KEY law_document_counters_sector (organization_id, unit_id, space_id, sector_id),
  CONSTRAINT law_document_counters_type_fk FOREIGN KEY (organization_id, unit_id, space_id, type_id)
    REFERENCES law_document_types (organization_id, unit_id, space_id, type_id) ON DELETE RESTRICT,
  CONSTRAINT law_document_counters_sector_fk FOREIGN KEY (organization_id, unit_id, space_id, sector_id)
    REFERENCES law_sectors (organization_id, unit_id, space_id, sector_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Número emitido. Nunca é apagado nem reaproveitado: a expedição cancelada só muda a situação dele.
CREATE TABLE IF NOT EXISTS law_document_numbers (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  type_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  sector_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  year SMALLINT UNSIGNED NOT NULL,
  number INT UNSIGNED NOT NULL,
  task_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  expedition_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  status ENUM('issued', 'cancelled') NOT NULL DEFAULT 'issued',
  issued_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  issued_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  issued_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, type_id, sector_id, year, number),
  UNIQUE KEY law_document_numbers_task (organization_id, unit_id, space_id, task_id),
  KEY law_document_numbers_expedition (organization_id, unit_id, space_id, expedition_id),
  CONSTRAINT law_document_numbers_counter_fk FOREIGN KEY (organization_id, unit_id, space_id, type_id, sector_id, year)
    REFERENCES law_document_counters (organization_id, unit_id, space_id, type_id, sector_id, year) ON DELETE RESTRICT,
  CONSTRAINT law_document_numbers_work_item_fk FOREIGN KEY (organization_id, unit_id, space_id, task_id)
    REFERENCES law_work_items (organization_id, unit_id, space_id, work_item_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Tipo de documento que a tarefa numera ao ser concluída. Nulo: não gera número.
ALTER TABLE law_task_model_versions
  ADD COLUMN number_type_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL;

INSERT IGNORE INTO law_document_types (organization_id, unit_id, space_id, type_id, name)
SELECT organization_id, unit_id, space_id, UUID(), 'Ofício' FROM law_work_spaces;
