-- Quem recebe os avisos pelo WhatsApp na unidade (Jorge, 02/01/2027): a equipe toda ou só as pessoas escolhidas, para não gastar créditos à toa.
-- Só acrescenta. A unidade que já ligou o canal continua com a equipe toda.
ALTER TABLE law_whatsapp_settings
  ADD COLUMN audience VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'all' AFTER daily_limit,
  ADD CONSTRAINT law_whatsapp_settings_audience_ck CHECK (audience IN ('all', 'chosen'));

CREATE TABLE law_whatsapp_members (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, issuer, subject),
  CONSTRAINT law_whatsapp_members_unit_fk FOREIGN KEY (organization_id, unit_id) REFERENCES law_units (organization_id, unit_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
