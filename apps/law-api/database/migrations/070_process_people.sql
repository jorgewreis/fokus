-- REI-707: vínculo de uma pessoa do cadastro com o processo, com papel. Lista fixa de nove papéis decidida em 11/12/2026.
-- Uma pessoa tem um só papel por processo (a chave primária impede o segundo), mas pode ter papéis diferentes em processos diferentes.
-- Réus anteriores seguem em law_process_defendants. Só os novos vínculos usam esta tabela.
-- provisional_id guarda a identificação provisória (REI-666) de quem não tem CPF nem CNPJ no cadastro. Vale para todos os papéis.
CREATE TABLE IF NOT EXISTS law_process_people (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  process_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  person_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  role_code VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  provisional_id VARCHAR(80) NULL,
  created_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, process_id, person_id),
  KEY law_process_people_person (organization_id, unit_id, person_id),
  KEY law_process_people_role (organization_id, unit_id, role_code),
  CONSTRAINT law_process_people_process_fk FOREIGN KEY (organization_id, unit_id, process_id)
    REFERENCES law_processes (organization_id, unit_id, process_id) ON DELETE RESTRICT,
  CONSTRAINT law_process_people_person_fk FOREIGN KEY (organization_id, unit_id, person_id)
    REFERENCES law_people (organization_id, unit_id, person_id) ON DELETE RESTRICT,
  CONSTRAINT law_process_people_creator_fk FOREIGN KEY (created_by_issuer, created_by_subject, organization_id, unit_id)
    REFERENCES law_user_unit_assignments (issuer, subject, organization_id, unit_id) ON DELETE RESTRICT,
  CONSTRAINT law_process_people_role_ck CHECK (role_code IN ('defendant', 'victim', 'defense_witness', 'prosecution_witness',
    'public_defender', 'defense_lawyer', 'prosecutor', 'private_prosecutor', 'interested_third_party'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
