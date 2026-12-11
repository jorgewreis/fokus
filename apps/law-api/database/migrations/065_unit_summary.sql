-- REI-719: cópia de consulta dos dados da unidade e da assinatura, enviada pelo Fokus Cloud. Não é editável no Law.
CREATE TABLE IF NOT EXISTS law_unit_profile (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name VARCHAR(160) NOT NULL,
  public_name VARCHAR(160) NULL,
  organization_name VARCHAR(200) NULL,
  document VARCHAR(32) NULL,
  address VARCHAR(300) NULL,
  city VARCHAR(120) NULL,
  contact VARCHAR(200) NULL,
  source_updated_at TIMESTAMP(3) NOT NULL,
  synced_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id),
  CONSTRAINT law_unit_profile_unit_fk FOREIGN KEY (organization_id, unit_id)
    REFERENCES law_units (organization_id, unit_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_unit_subscription (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  plan_code VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NULL,
  plan_name VARCHAR(160) NULL,
  status ENUM('active', 'grace', 'suspended', 'cancelled', 'none') NOT NULL DEFAULT 'none',
  started_on DATE NULL,
  valid_until DATE NULL,
  grace_until DATE NULL,
  source_updated_at TIMESTAMP(3) NOT NULL,
  synced_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id),
  CONSTRAINT law_unit_subscription_unit_fk FOREIGN KEY (organization_id, unit_id)
    REFERENCES law_units (organization_id, unit_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_unit_subscription_modules (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  module_code VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  module_name VARCHAR(160) NULL,
  status ENUM('active', 'suspended', 'expired') NOT NULL DEFAULT 'active',
  valid_until DATE NULL,
  PRIMARY KEY (organization_id, unit_id, module_code),
  CONSTRAINT law_unit_subscription_modules_fk FOREIGN KEY (organization_id, unit_id)
    REFERENCES law_unit_subscription (organization_id, unit_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
