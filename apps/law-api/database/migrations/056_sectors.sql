-- REI-681: setores da vara. Cada setor tem responsável, suplente e fila. Setor nunca é excluído: arquivado, some dos seletores mas o histórico fica.
CREATE TABLE IF NOT EXISTS law_sectors (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  sector_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name VARCHAR(80) NOT NULL,
  -- Cargo do chefe do setor, a pessoa responsável: Diretor de Secretaria no Cartório, Magistrado no Gabinete.
  head_title VARCHAR(80) NULL,
  status ENUM('active', 'archived') NOT NULL DEFAULT 'active',
  responsible_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  deputy_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, sector_id),
  UNIQUE KEY law_sectors_name (organization_id, unit_id, space_id, name),
  CONSTRAINT law_sectors_space_fk FOREIGN KEY (organization_id, unit_id, space_id)
    REFERENCES law_work_spaces (organization_id, unit_id, space_id) ON DELETE RESTRICT,
  CONSTRAINT law_sectors_people_ck CHECK (responsible_subject IS NULL OR deputy_subject IS NULL OR responsible_subject <> deputy_subject)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_sector_queue (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  sector_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  position SMALLINT UNSIGNED NOT NULL,
  subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  PRIMARY KEY (organization_id, unit_id, space_id, sector_id, position),
  UNIQUE KEY law_sector_queue_subject (organization_id, unit_id, space_id, sector_id, subject),
  CONSTRAINT law_sector_queue_sector_fk FOREIGN KEY (organization_id, unit_id, space_id, sector_id)
    REFERENCES law_sectors (organization_id, unit_id, space_id, sector_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Todo cartório judicial começa com dois setores, Cartório e Gabinete. Os espaços que já existem recebem os dois uma única vez.
INSERT INTO law_sectors (organization_id, unit_id, space_id, sector_id, name, head_title)
SELECT s.organization_id, s.unit_id, s.space_id, UUID(), d.name, d.head_title
FROM law_work_spaces AS s
JOIN (SELECT 'Cartório' AS name, 'Diretor de Secretaria' AS head_title UNION ALL SELECT 'Gabinete', 'Magistrado') AS d
WHERE s.status = 'active';
