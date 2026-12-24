-- Expedições, entrega 1 (decisão do Jorge, 23/12/2026): a tarefa do modelo de expedição aponta para o modelo de tarefa pelo identificador.
-- Até aqui a ligação era pelo nome, e renomear o modelo de tarefa a desfazia em silêncio. Nula: tarefa anterior a esta migração, que segue
-- ligada pelo nome até o modelo ser renomeado (o serviço grava o identificador antes de trocar o nome) ou ganhar versão nova.
ALTER TABLE law_expedition_template_version_tasks
  ADD COLUMN task_model_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER question_position,
  ADD KEY law_expedition_template_version_tasks_model (organization_id, unit_id, space_id, task_model_id),
  ADD CONSTRAINT law_expedition_template_version_tasks_model_fk FOREIGN KEY (organization_id, unit_id, space_id, task_model_id)
    REFERENCES law_task_models (organization_id, unit_id, space_id, model_id) ON DELETE RESTRICT;
