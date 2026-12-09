-- REI-662: contador do código sequencial das tarefas avulsas (TAR000001, TAR000002...), um por unidade.
CREATE TABLE IF NOT EXISTS law_task_code_counters (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  current_value BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (organization_id, unit_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
