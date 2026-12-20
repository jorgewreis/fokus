-- REI-840: avisos do sistema gerados por eventos de domínio e preferências de cada pessoa por tipo, canal e frequência.
-- O aviso guarda só um título genérico e, quando é de processo, a referência para conferir o sigilo na leitura e no envio.
CREATE TABLE IF NOT EXISTS law_system_notices (
  notice_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  recipient_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  recipient_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  notice_type VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  dedupe_key VARCHAR(160) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  title VARCHAR(200) NOT NULL,
  link VARCHAR(200) CHARACTER SET ascii COLLATE ascii_bin NULL,
  process_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  read_at TIMESTAMP(3) NULL,
  UNIQUE KEY law_system_notices_once (organization_id, unit_id, recipient_issuer, recipient_subject, dedupe_key),
  KEY law_system_notices_recipient (organization_id, unit_id, recipient_issuer, recipient_subject, read_at, created_at),
  KEY law_system_notices_created (created_at),
  CONSTRAINT law_system_notices_recipient_fk FOREIGN KEY (recipient_issuer, recipient_subject, organization_id, unit_id)
    REFERENCES law_user_unit_assignments (issuer, subject, organization_id, unit_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Sem linha vale o padrão do código: e-mail em resumo diário, mensageiros na hora, tarefas no envio diário.
CREATE TABLE IF NOT EXISTS law_notice_preferences (
  issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  notice_type VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  channel VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  frequency VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (issuer, subject, organization_id, unit_id, notice_type, channel),
  CONSTRAINT law_notice_preferences_channel_chk CHECK (channel IN ('email', 'telegram', 'whatsapp')),
  CONSTRAINT law_notice_preferences_frequency_chk CHECK (frequency IN ('immediate', 'digest', 'off')),
  CONSTRAINT law_notice_preferences_member_fk FOREIGN KEY (issuer, subject, organization_id, unit_id)
    REFERENCES law_user_unit_assignments (issuer, subject, organization_id, unit_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
