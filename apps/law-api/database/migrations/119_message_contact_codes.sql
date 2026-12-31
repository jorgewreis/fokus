-- Confirmação do e-mail dos avisos (Jorge, 30/12/2026). Só tabela nova. Guarda o pedido em andamento de cada pessoa: o endereço que ela
-- digitou e o resumo do código enviado a ele. O contato só vai a law_message_contacts depois do código certo, e o pedido sai daqui.
CREATE TABLE IF NOT EXISTS law_message_contact_codes (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  channel VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  address VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  code_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  sent_at_ms BIGINT UNSIGNED NOT NULL,
  expires_at_ms BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (organization_id, unit_id, issuer, subject, channel),
  KEY law_message_contact_codes_expiry (expires_at_ms),
  CONSTRAINT law_message_contact_codes_channel_chk CHECK (channel = 'email'),
  CONSTRAINT law_message_contact_codes_unit_fk FOREIGN KEY (organization_id, unit_id)
    REFERENCES law_units (organization_id, unit_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
