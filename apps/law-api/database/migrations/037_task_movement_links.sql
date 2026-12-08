-- Vínculo entre movimentos do DataJud e tarefas. Duas tabelas novas, aditivas e reversíveis com DROP TABLE, que só apaga o mapa e os vínculos.
-- Mapa: quais códigos de movimento do CNJ equivalem a um tipo de tarefa.
CREATE TABLE IF NOT EXISTS law_task_type_cnj_movements (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  item_type_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  movement_code INT UNSIGNED NOT NULL,
  PRIMARY KEY (organization_id, unit_id, space_id, item_type_id, movement_code),
  KEY law_task_type_cnj_movements_code (organization_id, unit_id, movement_code),
  CONSTRAINT law_task_type_cnj_movements_type_fk FOREIGN KEY (organization_id, unit_id, space_id, item_type_id)
    REFERENCES law_work_item_types (organization_id, unit_id, space_id, item_type_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Vínculo: uma tarefa para no máximo um movimento, e um movimento de um processo para no máximo uma tarefa.
-- O DataJud não entrega identificador próprio do movimento, então a chave é o código com a data e hora dele.
CREATE TABLE IF NOT EXISTS law_task_movement_links (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  work_item_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  process_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  movement_key VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  movement_code INT UNSIGNED NOT NULL,
  movement_at VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NULL,
  linked_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  linked_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  linked_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, work_item_id),
  UNIQUE KEY law_task_movement_links_movement (organization_id, unit_id, process_id, movement_key),
  CONSTRAINT law_task_movement_links_item_fk FOREIGN KEY (organization_id, unit_id, space_id, work_item_id)
    REFERENCES law_work_items (organization_id, unit_id, space_id, work_item_id) ON DELETE RESTRICT,
  CONSTRAINT law_task_movement_links_process_fk FOREIGN KEY (organization_id, unit_id, process_id)
    REFERENCES law_processes (organization_id, unit_id, process_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
