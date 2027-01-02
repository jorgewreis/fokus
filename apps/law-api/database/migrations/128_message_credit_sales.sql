-- Compra de créditos do WhatsApp (Jorge, 02/01/2027). A recarga e o pacote mensal vencem. A cortesia, sem data, não vence.
-- A compra devolvida no Fokus Cloud perde os créditos que restavam: revoked guarda quantos, para repetir a mesma resposta. Só acrescenta colunas.
ALTER TABLE law_message_credit_grants
  ADD COLUMN expires_at TIMESTAMP(3) NULL DEFAULT NULL AFTER granted_at,
  ADD COLUMN revoked INT UNSIGNED NULL DEFAULT NULL AFTER expires_at,
  ADD COLUMN revoked_at TIMESTAMP(3) NULL DEFAULT NULL AFTER revoked;
