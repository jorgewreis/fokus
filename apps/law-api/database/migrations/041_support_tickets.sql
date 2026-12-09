-- ADR-0003. Um chamado técnico admite vários acessos de suporte (entrar, testar e voltar para confirmar a correção).
-- A contagem é por organização, unidade, chamado e pessoa, e é incrementada a cada nova sessão de suporte.
CREATE TABLE IF NOT EXISTS law_support_tickets (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  ticket_id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  access_count INT UNSIGNED NOT NULL DEFAULT 0,
  first_access_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  last_access_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, ticket_id, issuer, subject)
);

ALTER TABLE law_support_sessions
  ADD COLUMN ticket_id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER reason;
