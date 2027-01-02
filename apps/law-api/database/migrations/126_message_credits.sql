-- Créditos pré-pagos dos canais pagos, hoje só o WhatsApp (Jorge, 01/01/2027). Um crédito vale uma mensagem. Só acrescenta tabelas.
-- A concessão vem do Fokus Cloud, com o identificador de lá, e guarda quanto ainda resta dela. O saldo da unidade é a soma do que resta.
CREATE TABLE law_message_credit_grants (
  grant_id CHAR(30) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  origin VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  granted INT UNSIGNED NOT NULL,
  remaining INT UNSIGNED NOT NULL,
  granted_at TIMESTAMP(3) NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT law_message_credit_grants_unit_fk FOREIGN KEY (organization_id, unit_id) REFERENCES law_units (organization_id, unit_id),
  CONSTRAINT law_message_credit_grants_remaining_chk CHECK (granted > 0 AND remaining <= granted),
  INDEX law_message_credit_grants_unit (organization_id, unit_id, granted_at, grant_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Cada uso de um crédito. A mensagem que não saiu devolve o crédito: a linha fica, com a hora da devolução. Não guarda pessoa, telefone nem texto.
CREATE TABLE law_message_credit_uses (
  use_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  grant_id CHAR(30) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  channel VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  delivery_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  used_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  refunded_at TIMESTAMP(3) NULL DEFAULT NULL,
  CONSTRAINT law_message_credit_uses_grant_fk FOREIGN KEY (grant_id) REFERENCES law_message_credit_grants (grant_id),
  INDEX law_message_credit_uses_unit (organization_id, unit_id, used_at),
  INDEX law_message_credit_uses_delivery (delivery_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
