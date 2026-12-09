-- REI-662: documento emitido por expedição (tipo, número, destinatário, setores e data de envio). Os setores ficam como texto até o cadastro de setores existir.
CREATE TABLE IF NOT EXISTS law_expedition_documents (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  expedition_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  document_type VARCHAR(80) NOT NULL,
  document_number VARCHAR(60) NULL,
  recipient VARCHAR(200) NULL,
  origin_sector VARCHAR(80) NULL,
  fulfillment_sector VARCHAR(80) NULL,
  planned_send_date DATE NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, expedition_id),
  CONSTRAINT law_expedition_documents_expedition_fk FOREIGN KEY (organization_id, unit_id, space_id, expedition_id)
    REFERENCES law_work_items (organization_id, unit_id, space_id, work_item_id) ON DELETE RESTRICT,
  CONSTRAINT law_expedition_documents_type_ck CHECK (CHAR_LENGTH(document_type) BETWEEN 1 AND 80)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
