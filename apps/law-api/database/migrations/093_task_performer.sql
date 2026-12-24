-- Responsável pela tarefa (Jorge, 23/12/2026): o modelo aponta uma pessoa ou um setor. No setor, recebe quem teve menos pontos nos últimos 30 dias.
-- Nulo: o modelo aponta uma pessoa, ou ainda usa as regras de alocação antigas.
ALTER TABLE law_task_model_versions
  ADD COLUMN performer_sector_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN is_signature BOOLEAN NOT NULL DEFAULT FALSE;
