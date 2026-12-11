-- REI-705: regras do cadastro decididas em 11/12/2026. Telefone com categoria (celular ou fixo) e um principal por pessoa,
-- canais WhatsApp (só o número, sem envio de mensagens) com no máximo um principal. O limite de um principal é conferido pela API.
ALTER TABLE law_person_phones
  ADD COLUMN category VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER label,
  ADD COLUMN is_primary BOOLEAN NOT NULL DEFAULT FALSE AFTER category,
  ADD CONSTRAINT law_person_phones_category_ck CHECK (category IS NULL OR category IN ('mobile', 'landline'));

-- Telefones já cadastrados: a categoria sai do formato do número (11 dígitos com 9 no começo é celular, 10 dígitos é fixo)
-- e o primeiro de cada pessoa passa a ser o principal. Número estrangeiro (com "+") fica sem categoria.
UPDATE law_person_phones SET category = 'mobile' WHERE phone_number REGEXP '^[0-9]{2}9[0-9]{8}$';
UPDATE law_person_phones SET category = 'landline' WHERE phone_number REGEXP '^[0-9]{2}[2-5][0-9]{7}$';
UPDATE law_person_phones SET is_primary = TRUE WHERE position = 0;

CREATE TABLE IF NOT EXISTS law_person_whatsapps (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  person_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  position TINYINT UNSIGNED NOT NULL,
  phone_number VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  label VARCHAR(40) NULL,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (organization_id, unit_id, person_id, position),
  CONSTRAINT law_person_whatsapps_person_fk FOREIGN KEY (organization_id, unit_id, person_id)
    REFERENCES law_people (organization_id, unit_id, person_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
