-- REI-829: a movimentação de setor derivada de uma consulta ao DataJud tem status próprio. A consulta grava a movimentação como
-- pendente na mesma transação do resultado, e o worker a aplica uma única vez, com nova tentativa depois de erro transitório.
ALTER TABLE law_court_consultations
  ADD COLUMN movement_status ENUM('none', 'pending', 'applied', 'skipped', 'failed') NOT NULL DEFAULT 'none' AFTER last_error,
  ADD COLUMN movement_titles JSON NULL AFTER movement_status,
  ADD COLUMN movement_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER movement_titles,
  ADD COLUMN movement_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER movement_key,
  ADD COLUMN movement_next_at TIMESTAMP(3) NULL AFTER movement_attempts,
  ADD COLUMN movement_claim_token CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER movement_next_at,
  ADD COLUMN movement_error VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER movement_claim_token,
  ADD KEY law_court_consultations_movement_due (movement_status, movement_next_at);

-- A mesma chave nunca gera duas movimentações do mesmo processo.
ALTER TABLE law_process_sector_moves
  ADD COLUMN idempotency_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER act,
  ADD UNIQUE KEY law_process_sector_moves_idempotency (organization_id, unit_id, idempotency_key);
