-- Envio da relação por e-mail e guarda do PDF por três meses (Jorge, 27/12/2026). Aditiva: nenhuma relação já aprovada é enviada.
-- recipient_email: endereço conferido na aprovação. Nulo quando a versão não tem para onde ir.
-- core_hash: conteúdo sem CPF, telefone e endereço. A aprovada só pede retificação quando ele muda, e não a cada telefone novo.
-- delivery_status nulo: nada foi mandado enviar. 'unknown': não se sabe se saiu, e só a chefia decide repetir.
ALTER TABLE law_control_list_reports
  ADD COLUMN recipient_email VARCHAR(254) CHARACTER SET ascii COLLATE ascii_general_ci NULL,
  ADD COLUMN core_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN delivery_status VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN delivery_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN delivery_at TIMESTAMP(3) NULL,
  ADD COLUMN delivery_code VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN sent_at TIMESTAMP(3) NULL,
  ADD COLUMN pdf_expired_at TIMESTAMP(3) NULL,
  ADD KEY law_control_list_reports_delivery (delivery_status, delivery_at),
  ADD CONSTRAINT law_control_list_reports_delivery_ck CHECK (delivery_status IS NULL OR (delivery_status IN ('queued', 'sending', 'sent', 'failed', 'unknown') AND status = 'approved' AND recipient_email IS NOT NULL)),
  ADD CONSTRAINT law_control_list_reports_sent_ck CHECK ((delivery_status <=> 'sent') = (sent_at IS NOT NULL)),
  DROP CHECK law_control_list_reports_file_ck,
  ADD CONSTRAINT law_control_list_reports_kept_ck CHECK (status NOT IN ('pending', 'approved') OR pdf IS NOT NULL OR (status = 'approved' AND pdf_expired_at IS NOT NULL));
