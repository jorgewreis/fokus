-- REI-666. Réu sem CPF: nome + identificação alternativa explícita (RG, certidão, observação provisória).
-- Com CPF, a regra anterior permanece (HMAC + quatro últimos dígitos). Sem CPF, cpf_* fica nulo.
ALTER TABLE law_process_defendants
  DROP CHECK law_process_defendants_last4_ck,
  MODIFY COLUMN cpf_hmac CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  MODIFY COLUMN cpf_last4 CHAR(4) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN alternative_id VARCHAR(120) NULL AFTER cpf_last4,
  ADD CONSTRAINT law_process_defendants_identity_ck CHECK (
    (cpf_hmac IS NOT NULL AND cpf_last4 REGEXP '^[0-9]{4}$')
    OR (alternative_id IS NOT NULL AND CHAR_LENGTH(TRIM(alternative_id)) BETWEEN 1 AND 120)
  ),
  ADD UNIQUE KEY law_process_defendants_alt (organization_id, unit_id, process_id, alternative_id);
