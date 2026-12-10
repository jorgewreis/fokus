-- REI-701: cadastro completo da pessoa, por pedido do Jorge (10/12/2026): data de nascimento, naturalidade e
-- listas de documentos, endereços, telefones e e-mails. Cada lista é regravada por inteiro na edição.
ALTER TABLE law_people
  ADD COLUMN birth_date DATE NULL AFTER full_name,
  ADD COLUMN birthplace VARCHAR(120) NULL AFTER birth_date;

-- O número do documento fica cifrado (AES-256-GCM, chave derivada do segredo de identidade da API).
-- O CPF também guarda um HMAC, que impede a mesma pessoa duas vezes na unidade.
CREATE TABLE IF NOT EXISTS law_person_documents (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  person_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  position TINYINT UNSIGNED NOT NULL,
  document_type VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  number_ciphertext VARBINARY(255) NOT NULL,
  issuer VARCHAR(60) NULL,
  cpf_hmac CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  PRIMARY KEY (organization_id, unit_id, person_id, position),
  UNIQUE KEY law_person_documents_cpf (organization_id, unit_id, cpf_hmac),
  CONSTRAINT law_person_documents_person_fk FOREIGN KEY (organization_id, unit_id, person_id)
    REFERENCES law_people (organization_id, unit_id, person_id) ON DELETE CASCADE,
  CONSTRAINT law_person_documents_type_ck CHECK (document_type IN ('cpf', 'rg', 'cnh', 'passport', 'oab', 'other')),
  CONSTRAINT law_person_documents_cpf_ck CHECK ((document_type = 'cpf') = (cpf_hmac IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_person_addresses (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  person_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  position TINYINT UNSIGNED NOT NULL,
  street VARCHAR(200) NOT NULL,
  street_number VARCHAR(20) NULL,
  complement VARCHAR(120) NULL,
  district VARCHAR(120) NULL,
  city VARCHAR(120) NOT NULL,
  state CHAR(2) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  postal_code CHAR(8) CHARACTER SET ascii COLLATE ascii_bin NULL,
  PRIMARY KEY (organization_id, unit_id, person_id, position),
  CONSTRAINT law_person_addresses_person_fk FOREIGN KEY (organization_id, unit_id, person_id)
    REFERENCES law_people (organization_id, unit_id, person_id) ON DELETE CASCADE,
  CONSTRAINT law_person_addresses_cep_ck CHECK (postal_code IS NULL OR postal_code REGEXP '^[0-9]{8}$')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_person_phones (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  person_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  position TINYINT UNSIGNED NOT NULL,
  phone_number VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  label VARCHAR(40) NULL,
  PRIMARY KEY (organization_id, unit_id, person_id, position),
  CONSTRAINT law_person_phones_person_fk FOREIGN KEY (organization_id, unit_id, person_id)
    REFERENCES law_people (organization_id, unit_id, person_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_person_emails (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  person_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  position TINYINT UNSIGNED NOT NULL,
  email VARCHAR(254) NOT NULL,
  PRIMARY KEY (organization_id, unit_id, person_id, position),
  CONSTRAINT law_person_emails_person_fk FOREIGN KEY (organization_id, unit_id, person_id)
    REFERENCES law_people (organization_id, unit_id, person_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
