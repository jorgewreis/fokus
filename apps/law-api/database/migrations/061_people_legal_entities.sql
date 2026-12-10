-- REI-701: pessoas físicas e jurídicas no mesmo cadastro (pedido do Jorge, 10/12/2026). Na jurídica, full_name é a
-- razão social, trade_name o nome fantasia e birth_date a data de constituição. Naturalidade não se aplica a ela.
ALTER TABLE law_people
  ADD COLUMN person_nature VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'natural' AFTER person_id,
  ADD COLUMN trade_name VARCHAR(255) NULL AFTER full_name,
  ADD CONSTRAINT law_people_nature_ck CHECK (person_nature IN ('natural', 'legal')),
  ADD CONSTRAINT law_people_legal_fields_ck CHECK (
    (person_nature = 'legal' AND birthplace IS NULL) OR (person_nature = 'natural' AND trade_name IS NULL));

-- O CNPJ entra entre os documentos e, como o CPF, guarda um HMAC que impede a mesma pessoa duas vezes na unidade.
-- A coluna do HMAC passa a se chamar tax_id_hmac porque serve aos dois.
ALTER TABLE law_person_documents
  DROP CHECK law_person_documents_cpf_ck,
  DROP CHECK law_person_documents_type_ck;

ALTER TABLE law_person_documents
  RENAME COLUMN cpf_hmac TO tax_id_hmac,
  RENAME INDEX law_person_documents_cpf TO law_person_documents_tax_id,
  ADD CONSTRAINT law_person_documents_type_ck CHECK (document_type IN ('cpf', 'cnpj', 'rg', 'cnh', 'passport', 'oab', 'other')),
  ADD CONSTRAINT law_person_documents_tax_id_ck CHECK ((document_type IN ('cpf', 'cnpj')) = (tax_id_hmac IS NOT NULL));

-- Vínculo de uma pessoa física com uma pessoa jurídica (sócio, representante legal, empregado…). A função é do vínculo,
-- não da pessoa. A API garante que person_id é física e company_id é jurídica, ambas da mesma unidade, porque o MySQL
-- não aceita CHECK em coluna com ação de chave estrangeira.
CREATE TABLE IF NOT EXISTS law_person_affiliations (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  person_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  company_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  position TINYINT UNSIGNED NOT NULL,
  role VARCHAR(80) NULL,
  PRIMARY KEY (organization_id, unit_id, person_id, company_id),
  KEY law_person_affiliations_company (organization_id, unit_id, company_id),
  CONSTRAINT law_person_affiliations_person_fk FOREIGN KEY (organization_id, unit_id, person_id)
    REFERENCES law_people (organization_id, unit_id, person_id) ON DELETE CASCADE,
  CONSTRAINT law_person_affiliations_company_fk FOREIGN KEY (organization_id, unit_id, company_id)
    REFERENCES law_people (organization_id, unit_id, person_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
