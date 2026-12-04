-- CPF is the canonical human identifier for a Law user. Keep only a keyed
-- HMAC and the last four digits and never persist the complete CPF in Law.
CREATE TABLE IF NOT EXISTS law_user_identity_links (
  issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  cpf_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  cpf_last_four CHAR(4) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  linked_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  linked_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  linked_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (issuer, subject),
  UNIQUE KEY law_user_identity_links_cpf (issuer, cpf_hash),
  UNIQUE KEY law_user_identity_links_subject_cpf (issuer, subject, cpf_hash),
  KEY law_user_identity_links_unit (organization_id, unit_id),
  CONSTRAINT law_user_identity_links_member_fk FOREIGN KEY (issuer, subject, organization_id, unit_id)
    REFERENCES law_user_unit_assignments (issuer, subject, organization_id, unit_id) ON DELETE CASCADE,
  CONSTRAINT law_user_identity_links_actor_fk FOREIGN KEY (linked_by_issuer, linked_by_subject, organization_id, unit_id)
    REFERENCES law_user_unit_assignments (issuer, subject, organization_id, unit_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Old Law sessions predate the CPF binding, so expire them during migration.
DELETE FROM law_sessions;
ALTER TABLE law_sessions
  ADD COLUMN cpf_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL AFTER subject,
  ADD UNIQUE KEY law_sessions_subject_cpf (issuer, subject, cpf_hash),
  ADD CONSTRAINT law_sessions_identity_fk FOREIGN KEY (issuer, subject, cpf_hash)
    REFERENCES law_user_identity_links (issuer, subject, cpf_hash) ON DELETE CASCADE;
