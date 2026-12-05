CREATE TABLE IF NOT EXISTS law_user_unit_roles (
  issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  role_code ENUM('administrator', 'lead', 'server') NOT NULL,
  status ENUM('active', 'suspended') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (issuer, subject, organization_id, unit_id),
  KEY law_user_unit_roles_scope (organization_id, unit_id, role_code, status),
  CONSTRAINT law_user_unit_roles_assignment_fk FOREIGN KEY (issuer, subject, organization_id, unit_id)
    REFERENCES law_user_unit_assignments (issuer, subject, organization_id, unit_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_module_entitlements (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  module_code VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  status ENUM('active', 'suspended', 'expired') NOT NULL DEFAULT 'active',
  valid_until TIMESTAMP(3) NULL,
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, module_code),
  CONSTRAINT law_module_entitlements_organization_fk FOREIGN KEY (organization_id)
    REFERENCES law_organizations (organization_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_user_permission_overrides (
  issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  permission_code VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  effect ENUM('grant', 'deny') NOT NULL,
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (issuer, subject, organization_id, unit_id, permission_code),
  CONSTRAINT law_user_permission_overrides_role_fk FOREIGN KEY (issuer, subject, organization_id, unit_id)
    REFERENCES law_user_unit_roles (issuer, subject, organization_id, unit_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_unit_policies (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  policy_code VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, policy_code),
  CONSTRAINT law_unit_policies_unit_fk FOREIGN KEY (organization_id, unit_id)
    REFERENCES law_units (organization_id, unit_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_unit_substitutes (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  lead_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  lead_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  substitute_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  substitute_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  valid_from TIMESTAMP(3) NOT NULL,
  valid_until TIMESTAMP(3) NULL,
  status ENUM('active', 'revoked') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, lead_issuer, lead_subject),
  KEY law_unit_substitutes_active (organization_id, unit_id, substitute_issuer, substitute_subject, status),
  CONSTRAINT law_unit_substitutes_lead_fk FOREIGN KEY (lead_issuer, lead_subject, organization_id, unit_id)
    REFERENCES law_user_unit_roles (issuer, subject, organization_id, unit_id) ON DELETE CASCADE,
  CONSTRAINT law_unit_substitutes_substitute_fk FOREIGN KEY (substitute_issuer, substitute_subject, organization_id, unit_id)
    REFERENCES law_user_unit_roles (issuer, subject, organization_id, unit_id) ON DELETE CASCADE,
  CONSTRAINT law_unit_substitutes_not_self_ck CHECK (lead_issuer <> substitute_issuer OR lead_subject <> substitute_subject),
  CONSTRAINT law_unit_substitutes_validity_ck CHECK (valid_until IS NULL OR valid_until > valid_from)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

ALTER TABLE law_work_items
  ADD COLUMN assignment_confirmed_at TIMESTAMP(3) NULL,
  ADD COLUMN assignment_confirmed_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN assignment_confirmed_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  ADD KEY law_work_items_assignment_confirmation (organization_id, unit_id, assignment_confirmed_at);
