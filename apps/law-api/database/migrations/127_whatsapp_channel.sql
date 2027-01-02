-- Envio de avisos pelo WhatsApp (Jorge, 01/01/2027). Só acrescenta tabelas e um índice.
-- A unidade só envia quando a chefia liga. daily_limit é o máximo de mensagens por pessoa em 24 horas.
CREATE TABLE law_whatsapp_settings (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  daily_limit TINYINT UNSIGNED NOT NULL DEFAULT 5,
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id),
  CONSTRAINT law_whatsapp_settings_unit_fk FOREIGN KEY (organization_id, unit_id) REFERENCES law_units (organization_id, unit_id),
  CONSTRAINT law_whatsapp_settings_limit_ck CHECK (daily_limit BETWEEN 1 AND 20)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Pedido de conexão: o código vai na mensagem que a própria pessoa manda pelo WhatsApp dela. Aqui fica só o resumo dele, por 15 minutos.
CREATE TABLE law_whatsapp_links (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  code_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  expires_at_ms BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (organization_id, unit_id, issuer, subject),
  UNIQUE KEY law_whatsapp_links_code (code_hash),
  INDEX law_whatsapp_links_expiry (expires_at_ms),
  CONSTRAINT law_whatsapp_links_unit_fk FOREIGN KEY (organization_id, unit_id) REFERENCES law_units (organization_id, unit_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Situação do modelo de mensagem na Meta, uma linha para todo o sistema. Sem conferência positiva recente, ou com pausa, nada é enviado.
CREATE TABLE law_whatsapp_state (
  state_id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  approved_at TIMESTAMP(3) NULL DEFAULT NULL,
  paused_at TIMESTAMP(3) NULL DEFAULT NULL,
  pause_reason VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT NULL,
  CONSTRAINT law_whatsapp_state_single_ck CHECK (state_id = 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Identificador que a Meta dá à pessoa, além do telefone: quem esconde o telefone pode pedir para sair só com ele.
ALTER TABLE law_message_contacts
  ADD COLUMN provider_user_id VARCHAR(150) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT NULL,
  ADD INDEX law_message_contacts_address (channel, address),
  ADD INDEX law_message_contacts_user (channel, provider_user_id);

-- Mensagens de uma pessoa nas últimas 24 horas, para o limite por pessoa.
ALTER TABLE law_message_deliveries ADD INDEX law_message_deliveries_person (organization_id, unit_id, issuer, subject, channel, created_at);
