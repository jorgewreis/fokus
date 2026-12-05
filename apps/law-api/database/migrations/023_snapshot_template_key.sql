-- Os instantâneos de tarefa passam a ser únicos por modelo: versões têm números locais a cada modelo,
-- e uma expedição migrada para outro modelo mantém os instantâneos do modelo anterior.
ALTER TABLE law_expedition_task_snapshots
  DROP PRIMARY KEY,
  ADD PRIMARY KEY (organization_id, unit_id, space_id, expedition_id, task_id, template_id, template_version_number);
