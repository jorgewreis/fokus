-- Expiração da sessão comum (Etapa 0 do plano de 12/12/2026): prazo total e prazo por inatividade, ambos em ms desde a época.
-- NULL só nas sessões gravadas antes desta migração, que o servidor trata como vencidas 12 h depois da emissão.
ALTER TABLE law_sessions
  ADD COLUMN expires_at_ms BIGINT UNSIGNED NULL AFTER mfa_methods,
  ADD COLUMN idle_expires_at_ms BIGINT UNSIGNED NULL AFTER expires_at_ms,
  ADD KEY law_sessions_expiry (expires_at_ms),
  ADD KEY law_sessions_idle_expiry (idle_expires_at_ms);

UPDATE law_sessions
SET expires_at_ms = issued_at_ms + 43200000, idle_expires_at_ms = issued_at_ms + 43200000
WHERE expires_at_ms IS NULL;
