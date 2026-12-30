-- Competências da unidade (Jorge, 29/12/2026). Uma tabela nova, sem mudar nenhuma existente. A gestão importa e remove complementos,
-- e a remoção guarda a linha, porque o que a unidade já expediu continua como nasceu. Os códigos são os de LAW_COMPETENCES, no contrato.
CREATE TABLE IF NOT EXISTS law_unit_competences (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  competence_code VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  status VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'active',
  status_since TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, competence_code),
  CONSTRAINT law_unit_competences_unit_fk FOREIGN KEY (organization_id, unit_id) REFERENCES law_units (organization_id, unit_id) ON DELETE RESTRICT,
  CONSTRAINT law_unit_competences_status_ck CHECK (status IN ('active', 'removed'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Até aqui o sistema inteiro foi desenhado para a competência criminal: toda unidade que já existe a usa.
INSERT IGNORE INTO law_unit_competences (organization_id, unit_id, competence_code)
SELECT organization_id, unit_id, 'criminal' FROM law_units;
