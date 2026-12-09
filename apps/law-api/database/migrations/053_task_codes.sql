-- REI-662: código único de tarefa. O ID é o prefixo TAR, a data e hora da criação (AAMMDDHHmmss, horário da Bahia) e 4 dígitos aleatórios. Esta tabela guarda todo código já emitido, por unidade, e o índice único impede repetição para sempre.
CREATE TABLE IF NOT EXISTS law_task_codes (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  task_code CHAR(19) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  issued_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, task_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
