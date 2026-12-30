-- Profissão e etiquetas dos contatos (Jorge, 30/12/2026). Só tabelas novas. O nome é único por unidade e tipo, sem diferença de acento ou
-- caixa (a collation), e quem o digita de novo usa o já gravado.
CREATE TABLE IF NOT EXISTS law_person_labels (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  label_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  kind VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name VARCHAR(60) NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, label_id),
  UNIQUE KEY law_person_labels_name (organization_id, unit_id, kind, name),
  CONSTRAINT law_person_labels_unit_fk FOREIGN KEY (organization_id, unit_id) REFERENCES law_units (organization_id, unit_id) ON DELETE RESTRICT,
  CONSTRAINT law_person_labels_kind_ck CHECK (kind IN ('profession', 'tag'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_person_label_links (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  person_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  label_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (organization_id, unit_id, person_id, label_id),
  KEY law_person_label_links_label (organization_id, unit_id, label_id, person_id),
  CONSTRAINT law_person_label_links_person_fk FOREIGN KEY (organization_id, unit_id, person_id)
    REFERENCES law_people (organization_id, unit_id, person_id) ON DELETE CASCADE,
  CONSTRAINT law_person_label_links_label_fk FOREIGN KEY (organization_id, unit_id, label_id)
    REFERENCES law_person_labels (organization_id, unit_id, label_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
