-- REI-727: convites e cadastros de pessoas feitos pelo Law (o Fokus Cloud continua dono de CPF, senha e 2FA).
-- Guarda só o necessário para mostrar "convite pendente": e-mail mascarado, perfil e quem convidou. Nunca guarda CPF nem o e-mail inteiro.
CREATE TABLE IF NOT EXISTS law_unit_invitations (
  invitation_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  kind ENUM('invite', 'register') NOT NULL,
  invited_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  invited_subject VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  email_masked VARCHAR(255) NOT NULL,
  display_name VARCHAR(255) NULL,
  role_code VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  invited_by_subject VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_at TIMESTAMP(3) NOT NULL,
  PRIMARY KEY (invitation_id),
  KEY law_unit_invitations_unit (organization_id, unit_id, created_at),
  KEY law_unit_invitations_subject (invited_issuer, invited_subject),
  CONSTRAINT law_unit_invitations_unit_fk FOREIGN KEY (organization_id, unit_id)
    REFERENCES law_units (organization_id, unit_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
