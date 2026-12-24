-- Cadastro único de atos (Expedições, 23/12/2026): cada ato tem setor de destino, modelo sugerido e movimentos do CNJ. As origens de
-- expedição passam a ser atos da mesma lista. Aditiva: law_expedition_options fica como está, sem uso.
-- contrato: só alarga o ato de 80 para 120, o tamanho que a origem aceitava. A versão anterior lê e grava como antes.
ALTER TABLE law_sector_move_acts MODIFY COLUMN act VARCHAR(120) NOT NULL;
ALTER TABLE law_sector_move_act_targets MODIFY COLUMN act VARCHAR(120) NOT NULL;

CREATE TABLE IF NOT EXISTS law_act_templates (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  act VARCHAR(120) NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  template_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (organization_id, unit_id, act),
  KEY law_act_templates_template (organization_id, unit_id, space_id, template_id),
  CONSTRAINT law_act_templates_template_fk FOREIGN KEY (organization_id, unit_id, space_id, template_id)
    REFERENCES law_expedition_templates (organization_id, unit_id, space_id, template_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Um movimento do CNJ vale por um ato só: a chave não leva o ato.
CREATE TABLE IF NOT EXISTS law_act_cnj_movements (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  movement_code INT UNSIGNED NOT NULL,
  act VARCHAR(120) NOT NULL,
  PRIMARY KEY (organization_id, unit_id, movement_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- As origens gravadas entram no fim da lista de atos, sem setor de destino. A unidade que ainda não tem lista a recebe na primeira leitura.
INSERT IGNORE INTO law_sector_move_acts (organization_id, unit_id, act, position)
SELECT o.organization_id, o.unit_id, o.label, 100 + MIN(o.position)
FROM law_expedition_options AS o
WHERE o.kind = 'origin'
  AND EXISTS (SELECT 1 FROM (SELECT DISTINCT organization_id, unit_id FROM law_sector_move_acts) AS a WHERE a.organization_id = o.organization_id AND a.unit_id = o.unit_id)
GROUP BY o.organization_id, o.unit_id, o.label;

-- A unidade que nunca abriu a tela de Origem usava as origens padrão.
INSERT IGNORE INTO law_sector_move_acts (organization_id, unit_id, act, position)
SELECT a.organization_id, a.unit_id, d.act, d.position
FROM (SELECT DISTINCT organization_id, unit_id FROM law_sector_move_acts) AS a
JOIN (SELECT 'Decisão' AS act, 101 AS position UNION ALL SELECT 'Audiência', 102 UNION ALL SELECT 'Petição', 103
  UNION ALL SELECT 'Ofício', 104 UNION ALL SELECT 'Interno da unidade', 105) AS d
WHERE NOT EXISTS (SELECT 1 FROM law_expedition_options AS o WHERE o.organization_id = a.organization_id AND o.unit_id = a.unit_id AND o.kind = 'origin');

-- "Decisão" vai para onde a unidade já manda "Decisão interlocutória".
INSERT IGNORE INTO law_sector_move_act_targets (organization_id, unit_id, act, space_id, sector_id)
SELECT t.organization_id, t.unit_id, 'Decisão', t.space_id, t.sector_id
FROM law_sector_move_act_targets AS t
JOIN law_sector_move_acts AS a ON a.organization_id = t.organization_id AND a.unit_id = t.unit_id AND a.act = 'Decisão'
WHERE t.act = 'Decisão interlocutória';
