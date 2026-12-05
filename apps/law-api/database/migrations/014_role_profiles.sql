CREATE TABLE IF NOT EXISTS law_unit_role_profiles (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  profile_code VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  display_name VARCHAR(80) NOT NULL,
  base_role ENUM('administrator', 'judge', 'lead', 'server') NOT NULL,
  status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
  created_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, profile_code),
  UNIQUE KEY law_unit_role_profiles_name (organization_id, unit_id, display_name),
  CONSTRAINT law_unit_role_profiles_unit_fk FOREIGN KEY (organization_id, unit_id)
    REFERENCES law_units (organization_id, unit_id) ON DELETE CASCADE,
  CONSTRAINT law_unit_role_profiles_creator_fk FOREIGN KEY (created_by_issuer, created_by_subject, organization_id, unit_id)
    REFERENCES law_user_unit_assignments (issuer, subject, organization_id, unit_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_unit_role_profile_permission_overrides (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  profile_code VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  permission_code VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  effect ENUM('grant', 'deny') NOT NULL,
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, profile_code, permission_code),
  CONSTRAINT law_unit_role_profile_permissions_profile_fk FOREIGN KEY (organization_id, unit_id, profile_code)
    REFERENCES law_unit_role_profiles (organization_id, unit_id, profile_code) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

ALTER TABLE law_user_unit_roles
  ADD COLUMN profile_code VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD KEY law_user_unit_roles_profile (organization_id, unit_id, profile_code),
  ADD CONSTRAINT law_user_unit_roles_profile_fk FOREIGN KEY (organization_id, unit_id, profile_code)
    REFERENCES law_unit_role_profiles (organization_id, unit_id, profile_code) ON DELETE RESTRICT;
