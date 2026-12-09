-- ADR-0003. Sessão de suporte da plataforma: curta, presa a uma unidade, com motivo informado ao entrar.
-- Não depende de atribuição nem de perfil da unidade, porque o administrador da plataforma não é membro dela.
CREATE TABLE IF NOT EXISTS law_support_sessions (
  session_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  cpf_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  reason VARCHAR(500) NOT NULL,
  issued_at_ms BIGINT UNSIGNED NOT NULL,
  authenticated_at_ms BIGINT UNSIGNED NOT NULL,
  mfa_verified_at_ms BIGINT UNSIGNED NOT NULL,
  mfa_methods JSON NOT NULL,
  expires_at_ms BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY law_support_sessions_subject (issuer, subject),
  KEY law_support_sessions_expiry (expires_at_ms)
);
