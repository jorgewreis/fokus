-- Registro diário do painel do Início, por nível de sigilo do processo: quem lê soma só os níveis que o perfil alcança.
-- Contagens do dia: gravadas uma vez, porque a situação dos processos e os prazos de ontem não podem ser recalculados.
CREATE TABLE IF NOT EXISTS law_process_daily_counts (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  snapshot_day DATE NOT NULL,
  confidentiality_level TINYINT UNSIGNED NOT NULL,
  active_processes INT UNSIGNED NOT NULL,
  due_soon_tasks INT UNSIGNED NOT NULL,
  captured_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, snapshot_day, confidentiality_level),
  CONSTRAINT law_process_daily_counts_unit_fk FOREIGN KEY (organization_id, unit_id)
    REFERENCES law_units (organization_id, unit_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
-- Andamentos do DataJud pela data do andamento: os últimos 90 dias são refeitos todo dia, porque a fonte publica com atraso.
CREATE TABLE IF NOT EXISTS law_process_daily_movements (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  movement_day DATE NOT NULL,
  confidentiality_level TINYINT UNSIGNED NOT NULL,
  movements INT UNSIGNED NOT NULL,
  captured_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, movement_day, confidentiality_level),
  CONSTRAINT law_process_daily_movements_unit_fk FOREIGN KEY (organization_id, unit_id)
    REFERENCES law_units (organization_id, unit_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
