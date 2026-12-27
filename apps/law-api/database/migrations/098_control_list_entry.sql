-- Entrada na lista de controle pela expedição (Jorge, 26/12/2026): concluir a tarefa cujo modelo aponta uma lista inclui nela as pessoas
-- escolhidas. Aditiva. Nulo: a tarefa não inclui em lista nenhuma.
ALTER TABLE law_task_model_versions
  ADD COLUMN control_list_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL;

-- Tarefa que originou o registro. Reaberta e concluída de novo, ela não inclui outra vez.
ALTER TABLE law_control_list_records
  ADD COLUMN origin_space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN origin_task_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD KEY law_control_list_records_origin (organization_id, unit_id, origin_space_id, origin_task_id);
