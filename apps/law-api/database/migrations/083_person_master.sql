-- REI-842, pessoa mestre. Só acrescenta colunas e tabelas (expand-only, REI-844).
-- Sigilo da pessoa nos graus do processo (REI-533). O padrão 0 mantém todas as pessoas como estão.
ALTER TABLE law_people
  ADD COLUMN confidentiality_level TINYINT UNSIGNED NOT NULL DEFAULT 0,
  ADD CONSTRAINT law_people_confidentiality_ck CHECK (confidentiality_level BETWEEN 0 AND 5);

-- Sinal de possível duplicata por documento parcial: HMAC do final visível na máscara do CPF ou do CNPJ, nunca o número.
-- As linhas antigas são preenchidas pela rotina person-document-hints, que abre o número só para calcular o sinal.
ALTER TABLE law_person_documents
  ADD COLUMN number_hint CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD KEY law_person_documents_hint (organization_id, unit_id, document_type, number_hint);

-- Procedência por contato: de onde veio, quem informou, quando e quando foi conferido.
ALTER TABLE law_person_addresses
  ADD COLUMN source VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN informed_by VARCHAR(120) NULL,
  ADD COLUMN informed_at DATE NULL,
  ADD COLUMN verified_at TIMESTAMP(3) NULL,
  ADD CONSTRAINT law_person_addresses_source_ck CHECK (source IS NULL OR source IN ('person', 'case_file', 'police', 'court_system', 'third_party', 'other'));

ALTER TABLE law_person_phones
  ADD COLUMN source VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN informed_by VARCHAR(120) NULL,
  ADD COLUMN informed_at DATE NULL,
  ADD COLUMN verified_at TIMESTAMP(3) NULL,
  ADD CONSTRAINT law_person_phones_source_ck CHECK (source IS NULL OR source IN ('person', 'case_file', 'police', 'court_system', 'third_party', 'other'));

ALTER TABLE law_person_whatsapps
  ADD COLUMN source VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN informed_by VARCHAR(120) NULL,
  ADD COLUMN informed_at DATE NULL,
  ADD COLUMN verified_at TIMESTAMP(3) NULL,
  ADD CONSTRAINT law_person_whatsapps_source_ck CHECK (source IS NULL OR source IN ('person', 'case_file', 'police', 'court_system', 'third_party', 'other'));

ALTER TABLE law_person_emails
  ADD COLUMN source VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN informed_by VARCHAR(120) NULL,
  ADD COLUMN informed_at DATE NULL,
  ADD COLUMN verified_at TIMESTAMP(3) NULL,
  ADD CONSTRAINT law_person_emails_source_ck CHECK (source IS NULL OR source IN ('person', 'case_file', 'police', 'court_system', 'third_party', 'other'));

-- Unificação manual e auditada. A foto guarda a pessoa absorvida e o que foi reposto, para desfazer.
-- O documento fica na foto como estava no banco (cifrado). Sem chave estrangeira para as pessoas: a absorvida deixa de existir.
CREATE TABLE IF NOT EXISTS law_person_merges (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  merge_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  survivor_person_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  absorbed_person_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  absorbed_name VARCHAR(255) NOT NULL,
  reason VARCHAR(500) NOT NULL,
  snapshot JSON NOT NULL,
  moved JSON NOT NULL,
  merged_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  merged_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  merged_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  undone_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NULL,
  undone_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  undone_at TIMESTAMP(3) NULL,
  PRIMARY KEY (organization_id, unit_id, merge_id),
  KEY law_person_merges_survivor (organization_id, unit_id, survivor_person_id, merged_at),
  KEY law_person_merges_absorbed (organization_id, unit_id, absorbed_person_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Quem estava impedido de excluir contatos fica impedido também de unificar (person.merge, mesma trava).
INSERT INTO law_unit_role_profile_permission_overrides (organization_id, unit_id, profile_code, permission_code, effect)
SELECT organization_id, unit_id, profile_code, 'person.merge', 'deny'
FROM law_unit_role_profile_permission_overrides
WHERE permission_code = 'person.delete' AND effect = 'deny'
ON DUPLICATE KEY UPDATE effect = VALUES(effect);

INSERT INTO law_user_permission_overrides (issuer, subject, organization_id, unit_id, permission_code, effect)
SELECT issuer, subject, organization_id, unit_id, 'person.merge', 'deny'
FROM law_user_permission_overrides
WHERE permission_code = 'person.delete' AND effect = 'deny'
ON DUPLICATE KEY UPDATE effect = VALUES(effect);
