-- REI-932: cada ato que move o processo tem o seu setor de destino, e a unidade tem o seu setor inicial (onde está o processo que
-- nunca foi movido). Até aqui os dois saíam do nome do setor, "Cartório" e "Gabinete". Aditiva: a versão anterior não lê estas tabelas.
CREATE TABLE IF NOT EXISTS law_process_entry_sectors (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  sector_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (organization_id, unit_id),
  CONSTRAINT law_process_entry_sectors_sector_fk FOREIGN KEY (organization_id, unit_id, space_id, sector_id)
    REFERENCES law_sectors (organization_id, unit_id, space_id, sector_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_sector_move_act_targets (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  act VARCHAR(80) NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  sector_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (organization_id, unit_id, act),
  CONSTRAINT law_sector_move_act_targets_sector_fk FOREIGN KEY (organization_id, unit_id, space_id, sector_id)
    REFERENCES law_sectors (organization_id, unit_id, space_id, sector_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- O setor inicial de quem já existe é o que a regra antiga usava: o Cartório do primeiro espaço ativo com Cartório e Gabinete ativos.
INSERT IGNORE INTO law_process_entry_sectors (organization_id, unit_id, space_id, sector_id)
SELECT s.organization_id, s.unit_id, s.space_id, s.sector_id
FROM law_sectors AS s
JOIN law_sectors AS g ON g.organization_id = s.organization_id AND g.unit_id = s.unit_id AND g.space_id = s.space_id AND g.name = 'Gabinete' AND g.status = 'active'
JOIN law_work_spaces AS w ON w.organization_id = s.organization_id AND w.unit_id = s.unit_id AND w.space_id = s.space_id AND w.status = 'active'
WHERE s.name = 'Cartório' AND s.status = 'active'
ORDER BY s.organization_id, s.unit_id, s.space_id;

-- Os atos já cadastrados continuam levando ao mesmo setor de antes.
INSERT IGNORE INTO law_sector_move_act_targets (organization_id, unit_id, act, space_id, sector_id)
SELECT a.organization_id, a.unit_id, a.act, e.space_id, e.sector_id
FROM law_sector_move_acts AS a
JOIN law_process_entry_sectors AS e ON e.organization_id = a.organization_id AND e.unit_id = a.unit_id;

-- O caminho de volta: a conclusão leva o processo ao Gabinete. O tribunal escreve das duas formas.
INSERT IGNORE INTO law_sector_move_act_targets (organization_id, unit_id, act, space_id, sector_id)
SELECT e.organization_id, e.unit_id, d.act, g.space_id, g.sector_id
FROM law_process_entry_sectors AS e
JOIN law_sectors AS g ON g.organization_id = e.organization_id AND g.unit_id = e.unit_id AND g.space_id = e.space_id AND g.name = 'Gabinete' AND g.status = 'active'
JOIN (SELECT 'Conclusão' AS act UNION ALL SELECT 'Conclusos') AS d;

INSERT IGNORE INTO law_sector_move_acts (organization_id, unit_id, act, position)
SELECT t.organization_id, t.unit_id, d.act, last.position + d.position
FROM law_process_entry_sectors AS t
JOIN (SELECT organization_id, unit_id, MAX(position) AS position FROM law_sector_move_acts GROUP BY organization_id, unit_id) AS last
  ON last.organization_id = t.organization_id AND last.unit_id = t.unit_id
JOIN (SELECT 'Conclusão' AS act, 1 AS position UNION ALL SELECT 'Conclusos', 2) AS d;
