-- REI-658. O nome do réu deixa de ser obrigatório no processo e os réus passam a ter tabela própria,
-- cada um com nome e CPF obrigatórios, em qualquer quantidade. O CPF nunca é gravado em claro.
-- Ficam o HMAC (mesma regra do vínculo por CPF, REI-535) e os quatro últimos dígitos para exibição.
ALTER TABLE law_processes MODIFY COLUMN defendant_name VARCHAR(255) NULL;

CREATE TABLE IF NOT EXISTS law_process_defendants (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  process_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  defendant_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  full_name VARCHAR(255) NOT NULL,
  cpf_hmac CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  cpf_last4 CHAR(4) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, process_id, defendant_id),
  UNIQUE KEY law_process_defendants_cpf (organization_id, unit_id, process_id, cpf_hmac),
  CONSTRAINT law_process_defendants_process_fk FOREIGN KEY (organization_id, unit_id, process_id)
    REFERENCES law_processes (organization_id, unit_id, process_id) ON DELETE RESTRICT,
  CONSTRAINT law_process_defendants_creator_fk FOREIGN KEY (created_by_issuer, created_by_subject, organization_id, unit_id)
    REFERENCES law_user_unit_assignments (issuer, subject, organization_id, unit_id) ON DELETE RESTRICT,
  CONSTRAINT law_process_defendants_last4_ck CHECK (cpf_last4 REGEXP '^[0-9]{4}$')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
