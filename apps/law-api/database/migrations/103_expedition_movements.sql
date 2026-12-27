-- Movimentação do DataJud que deu origem à expedição (Jorge, 27/12/2026). Aditiva: as expedições anteriores ficam sem vínculo.
-- movement_key: código e data e hora, como em law_task_movement_links, porque o DataJud não entrega identificador próprio.
-- court_movement_id: identificador da movimentação no sistema do tribunal, digitado por quem cria. Nulo quando não informado.
-- A mesma movimentação pode dar origem a mais de uma expedição, e a tela avisa.
CREATE TABLE IF NOT EXISTS law_expedition_movements (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  expedition_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  process_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  movement_key VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  movement_code INT UNSIGNED NOT NULL,
  movement_at VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NULL,
  movement_title VARCHAR(500) NOT NULL,
  court_movement_id VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NULL,
  linked_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, expedition_id),
  KEY law_expedition_movements_movement (organization_id, unit_id, process_id, movement_key),
  CONSTRAINT law_expedition_movements_item_fk FOREIGN KEY (organization_id, unit_id, space_id, expedition_id)
    REFERENCES law_work_items (organization_id, unit_id, space_id, work_item_id) ON DELETE RESTRICT,
  CONSTRAINT law_expedition_movements_process_fk FOREIGN KEY (organization_id, unit_id, process_id)
    REFERENCES law_processes (organization_id, unit_id, process_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
