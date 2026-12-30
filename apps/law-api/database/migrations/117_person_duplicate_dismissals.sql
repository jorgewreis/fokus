-- Revisão de duplicados (Jorge, 30/12/2026): par de contatos parecidos que alguém conferiu e disse serem pessoas diferentes.
-- O par guarda sempre o menor id primeiro. Sai junto com a pessoa, na exclusão ou na unificação.
CREATE TABLE IF NOT EXISTS law_person_duplicate_dismissals (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  first_person_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  second_person_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  dismissed_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  dismissed_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  dismissed_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, first_person_id, second_person_id),
  KEY law_person_duplicate_dismissals_second (organization_id, unit_id, second_person_id),
  CONSTRAINT law_person_duplicate_dismissals_first_fk FOREIGN KEY (organization_id, unit_id, first_person_id)
    REFERENCES law_people (organization_id, unit_id, person_id) ON DELETE CASCADE,
  CONSTRAINT law_person_duplicate_dismissals_second_fk FOREIGN KEY (organization_id, unit_id, second_person_id)
    REFERENCES law_people (organization_id, unit_id, person_id) ON DELETE CASCADE,
  CONSTRAINT law_person_duplicate_dismissals_order_ck CHECK (first_person_id < second_person_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
