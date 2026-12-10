-- REI-683: setor atual do processo e movimentação entre setores. O processo é movido do Gabinete para o Cartório quando surge um ato
-- da lista abaixo (Despacho, Sentença, Decisão interlocutória, Termo de audiência...), por movimentação manual, por modelo de expedição ou por nova consulta ao DataJud.
CREATE TABLE IF NOT EXISTS law_sector_move_acts (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  act VARCHAR(80) NOT NULL,
  position SMALLINT UNSIGNED NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (organization_id, unit_id, act)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_process_sectors (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  process_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  sector_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  moved_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  origin ENUM('manual', 'model', 'datajud') NOT NULL,
  act VARCHAR(255) NULL,
  PRIMARY KEY (organization_id, unit_id, process_id),
  KEY law_process_sectors_sector (organization_id, unit_id, space_id, sector_id),
  CONSTRAINT law_process_sectors_process_fk FOREIGN KEY (organization_id, unit_id, process_id)
    REFERENCES law_processes (organization_id, unit_id, process_id) ON DELETE RESTRICT,
  CONSTRAINT law_process_sectors_sector_fk FOREIGN KEY (organization_id, unit_id, space_id, sector_id)
    REFERENCES law_sectors (organization_id, unit_id, space_id, sector_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_process_sector_moves (
  event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  process_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  from_sector_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  to_sector_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  origin ENUM('manual', 'model', 'datajud') NOT NULL,
  act VARCHAR(255) NULL,
  moved_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NULL,
  moved_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  moved_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (event_id),
  KEY law_process_sector_moves_process (organization_id, unit_id, process_id, moved_at),
  CONSTRAINT law_process_sector_moves_process_fk FOREIGN KEY (organization_id, unit_id, process_id)
    REFERENCES law_processes (organization_id, unit_id, process_id) ON DELETE RESTRICT,
  CONSTRAINT law_process_sector_moves_to_fk FOREIGN KEY (organization_id, unit_id, space_id, to_sector_id)
    REFERENCES law_sectors (organization_id, unit_id, space_id, sector_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Atos que movem o processo do Gabinete para o Cartório, em cada unidade que já existe.
INSERT IGNORE INTO law_sector_move_acts (organization_id, unit_id, act, position)
SELECT DISTINCT s.organization_id, s.unit_id, d.act, d.position
FROM law_work_spaces AS s
JOIN (SELECT 'Despacho' AS act, 1 AS position UNION ALL SELECT 'Sentença', 2 UNION ALL SELECT 'Decisão interlocutória', 3
  UNION ALL SELECT 'Termo de audiência', 4) AS d;
