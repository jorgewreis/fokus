-- Ciclo de vida de acesso (REI-845). Só expansão.
-- Lotação com validade e tipo de vínculo vindos do Cloud. access_ends_at_ms é o fim do último dia de validade no fuso da
-- unidade, calculado pelo Law ao receber a projeção, para a sessão ser recusada mesmo com a projeção atrasada.
ALTER TABLE law_user_unit_assignments
  ADD COLUMN bond_type VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER status,
  ADD COLUMN valid_until DATE NULL AFTER bond_type,
  ADD COLUMN access_ends_at_ms BIGINT UNSIGNED NULL AFTER valid_until,
  ADD KEY law_user_unit_assignments_valid_until (valid_until);

-- Minhas sessões: navegador e sistema resumidos no servidor, IP mascarado e último uso. O IP completo só vai à auditoria.
ALTER TABLE law_sessions
  ADD COLUMN client_summary VARCHAR(80) NULL AFTER idle_expires_at_ms,
  ADD COLUMN ip_masked VARCHAR(48) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER client_summary,
  ADD COLUMN last_seen_at_ms BIGINT UNSIGNED NULL AFTER ip_masked,
  ADD KEY law_sessions_identity (issuer, subject, cpf_hash);

-- Limite de requisições compartilhado entre instâncias. A chave é um hash, sem IP nem conta em claro.
CREATE TABLE IF NOT EXISTS law_rate_limit_buckets (
  bucket_key_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  window_start_ms BIGINT UNSIGNED NOT NULL,
  hits INT UNSIGNED NOT NULL DEFAULT 0,
  expires_at_ms BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (bucket_key_hash, window_start_ms),
  KEY law_rate_limit_buckets_expiry (expires_at_ms)
) ENGINE=InnoDB DEFAULT CHARSET=ascii COLLATE=ascii_bin;
