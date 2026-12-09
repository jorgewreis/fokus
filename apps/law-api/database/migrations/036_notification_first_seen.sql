-- Central de avisos: quando cada aviso apareceu pela primeira vez para o usuário. Os avisos continuam derivados do estado
-- do trabalho, e só esta data e a leitura (020) são gravadas. Aditiva e reversível com DROP TABLE, que só apaga as datas.
CREATE TABLE IF NOT EXISTS law_notification_first_seen (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  notification_key VARCHAR(190) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  first_seen_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, subject, issuer, notification_key),
  CONSTRAINT law_notification_first_seen_space_fk FOREIGN KEY (organization_id, unit_id, space_id)
    REFERENCES law_work_spaces (organization_id, unit_id, space_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
