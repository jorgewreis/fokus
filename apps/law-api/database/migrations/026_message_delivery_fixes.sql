-- REI-539. Correções do envio: a reserva expira (claimed_at) e a chave de entrega inclui o workspace.
ALTER TABLE law_message_deliveries
  ADD COLUMN space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '' AFTER unit_id,
  ADD COLUMN claimed_at TIMESTAMP(3) NULL AFTER attempts,
  DROP INDEX law_message_deliveries_once,
  ADD UNIQUE KEY law_message_deliveries_once (organization_id, unit_id, space_id, issuer, subject, channel, notification_key);
