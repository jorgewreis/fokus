-- Vários perfis por pessoa na unidade (REI-672, decisão do Jorge em 09/12/2026).
-- A lotação continua com uma linha por pessoa e unidade em law_user_unit_roles, e os perfis
-- passam a ser linhas desta tabela filha. Permissões efetivas = união dos perfis.
-- A linha de law_user_unit_roles guarda o perfil principal (o de maior precedência) para exibição.
CREATE TABLE IF NOT EXISTS law_user_unit_role_profiles (
  issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  profile_key VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  role_code ENUM('administrator', 'judge', 'lead', 'server') NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (issuer, subject, organization_id, unit_id, profile_key),
  KEY law_user_unit_role_profiles_role (organization_id, unit_id, role_code),
  KEY law_user_unit_role_profiles_profile (organization_id, unit_id, profile_key),
  CONSTRAINT law_user_unit_role_profiles_role_fk FOREIGN KEY (issuer, subject, organization_id, unit_id)
    REFERENCES law_user_unit_roles (issuer, subject, organization_id, unit_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT IGNORE INTO law_user_unit_role_profiles (issuer, subject, organization_id, unit_id, profile_key, role_code)
  SELECT issuer, subject, organization_id, unit_id, COALESCE(profile_code, role_code), role_code FROM law_user_unit_roles;
