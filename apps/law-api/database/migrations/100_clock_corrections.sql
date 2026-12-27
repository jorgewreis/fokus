-- Horários gravados com o fuso errado (REI-940). Só cria as tabelas de guarda: a correção roda uma única vez, na partida da
-- API que fixa a conexão em UTC (src/clock-correction.ts), e grava aqui o valor original de cada data antes de mudá-la.
CREATE TABLE IF NOT EXISTS law_clock_correction_runs (
  run_id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  server_offset_minutes SMALLINT NOT NULL,
  corrected_values INT UNSIGNED NOT NULL,
  applied_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT law_clock_correction_runs_single_ck CHECK (run_id = 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Os dois valores ficam em UTC. `row_key` são os valores da chave primária da linha, na ordem da chave.
CREATE TABLE IF NOT EXISTS law_clock_corrections (
  correction_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  source_table VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  source_column VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  row_key JSON NOT NULL,
  old_value DATETIME(3) NOT NULL,
  new_value DATETIME(3) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
