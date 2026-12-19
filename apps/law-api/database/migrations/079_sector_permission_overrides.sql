-- REI-838: concessões e restrições por setor. Um ajuste vale só no setor indicado: conceder process.catalog.manage
-- no setor A não o concede no B, e negar no setor A não o tira dos demais. Migração só de expansão (tabela nova).
-- A pessoa precisa estar lotada na unidade (some com a lotação) e o setor precisa existir (setor não se exclui, só arquiva).
CREATE TABLE IF NOT EXISTS law_user_sector_permission_overrides (
  issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  sector_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  permission_code VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  effect ENUM('grant', 'deny') NOT NULL,
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (issuer, subject, organization_id, unit_id, space_id, sector_id, permission_code),
  KEY law_user_sector_permission_overrides_sector (organization_id, unit_id, space_id, sector_id),
  CONSTRAINT law_user_sector_permission_overrides_role_fk FOREIGN KEY (issuer, subject, organization_id, unit_id)
    REFERENCES law_user_unit_roles (issuer, subject, organization_id, unit_id) ON DELETE CASCADE,
  CONSTRAINT law_user_sector_permission_overrides_sector_fk FOREIGN KEY (organization_id, unit_id, space_id, sector_id)
    REFERENCES law_sectors (organization_id, unit_id, space_id, sector_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
