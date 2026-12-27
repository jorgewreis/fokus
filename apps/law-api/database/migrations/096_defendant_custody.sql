-- Situação prisional do réu (Jorge, 26/12/2026). O status "réu preso" é da pessoa e decorre das prisões ativas. Em cada processo ela está
-- presa ou solta. Uma prisão nasce de um processo da unidade (process_id) ou de outro juízo (process_id nulo, com o número informado).
CREATE TABLE IF NOT EXISTS law_person_custodies (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  custody_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  person_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  process_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  external_process VARCHAR(40) NULL,
  external_court VARCHAR(160) NULL,
  custody_type VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  facility VARCHAR(160) NULL,
  started_on DATE NOT NULL,
  review_base_on DATE NOT NULL,
  checked_on DATE NULL,
  ended_on DATE NULL,
  end_reason VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NULL,
  -- Uma prisão ativa por pessoa e processo. Nulo quando encerrada ou de outro juízo.
  active_process_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin GENERATED ALWAYS AS (IF(ended_on IS NULL, process_id, NULL)) STORED,
  created_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, custody_id),
  UNIQUE KEY law_person_custodies_active (organization_id, unit_id, person_id, active_process_id),
  KEY law_person_custodies_person (organization_id, unit_id, person_id, ended_on),
  KEY law_person_custodies_process (organization_id, unit_id, process_id, ended_on),
  CONSTRAINT law_person_custodies_person_fk FOREIGN KEY (organization_id, unit_id, person_id)
    REFERENCES law_people (organization_id, unit_id, person_id) ON DELETE RESTRICT,
  CONSTRAINT law_person_custodies_process_fk FOREIGN KEY (organization_id, unit_id, process_id)
    REFERENCES law_processes (organization_id, unit_id, process_id) ON DELETE RESTRICT,
  CONSTRAINT law_person_custodies_type_ck CHECK (custody_type IN ('flagrante', 'temporary', 'preventive', 'sentence', 'other')),
  CONSTRAINT law_person_custodies_origin_ck CHECK (process_id IS NULL OR (external_process IS NULL AND external_court IS NULL AND checked_on IS NULL)),
  CONSTRAINT law_person_custodies_external_ck CHECK (process_id IS NOT NULL OR (external_court IS NOT NULL AND checked_on IS NOT NULL)),
  CONSTRAINT law_person_custodies_end_ck CHECK ((ended_on IS NULL) = (end_reason IS NULL) AND (ended_on IS NULL OR ended_on >= started_on)),
  CONSTRAINT law_person_custodies_reason_ck CHECK (end_reason IS NULL OR end_reason IN ('release', 'revocation', 'relaxation', 'substitution', 'sentence_served', 'transfer', 'mistake', 'other'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- "Preso em outro processo" é prioridade própria. contrato: só alarga as duas listas de códigos aceitos, a versão anterior grava como antes.
ALTER TABLE law_process_legal_priorities
  DROP CHECK law_process_legal_priorities_code_ck,
  ADD CONSTRAINT law_process_legal_priorities_code_ck CHECK (priority_code IN
    ('child_or_adolescent', 'person_with_disability', 'elderly', 'detained_defendant', 'domestic_violence', 'detained_elsewhere')),
  -- Marca posta pelo sistema a partir da situação prisional sai sozinha com ela. A posta à mão, não.
  ADD COLUMN from_custody BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE law_legal_priority_weights
  DROP CHECK law_legal_priority_weights_code_ck,
  ADD CONSTRAINT law_legal_priority_weights_code_ck CHECK (priority_code IN
    ('child_or_adolescent', 'person_with_disability', 'elderly', 'detained_defendant', 'domestic_violence', 'detained_elsewhere'));
