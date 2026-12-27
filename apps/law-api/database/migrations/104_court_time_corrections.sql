-- Horários do DataJud lidos com o fuso errado (Jorge, 27/12/2026). Só cria a marca: a correção roda uma única vez, na partida da
-- API que já lê a hora certa (src/court-time-correction.ts), porque depende do fuso de cada unidade.
CREATE TABLE IF NOT EXISTS law_court_time_correction_runs (
  run_id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  corrected_consultations INT UNSIGNED NOT NULL,
  corrected_links INT UNSIGNED NOT NULL,
  applied_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT law_court_time_correction_runs_single_ck CHECK (run_id = 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
