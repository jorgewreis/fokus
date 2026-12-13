-- Retrato diário das contagens da Central (uma linha por espaço e dia). Aplicada pelo executor como qualquer outra:
-- o migrador não lê comentários, e a 035 (DROP COLUMN mine) só funciona com esta tabela criada.
-- Índice e chave pensados para leitura por espaço e intervalo de dias, sem ler a tabela de tarefas.
CREATE TABLE IF NOT EXISTS law_central_daily_snapshots (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  snapshot_day DATE NOT NULL,
  mine INT UNSIGNED NOT NULL,
  overdue INT UNSIGNED NOT NULL,
  due_today INT UNSIGNED NOT NULL,
  pending_confirmation INT UNSIGNED NOT NULL,
  captured_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, snapshot_day),
  CONSTRAINT law_central_daily_snapshots_space_fk FOREIGN KEY (organization_id, unit_id, space_id)
    REFERENCES law_work_spaces (organization_id, unit_id, space_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
