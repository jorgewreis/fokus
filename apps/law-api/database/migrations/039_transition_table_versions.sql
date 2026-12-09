-- REI-662. Versionamento da tabela de transições: cada linha vale de valid_from até valid_to
-- (NULL = vigente). Um item usa a versão vigente no instante em que foi criado; assim, uma
-- alteração da chefia vale só para itens novos e os em andamento seguem a tabela antiga.
-- Linhas existentes valem desde sempre (valid_from = 1970), logo todos os itens atuais as seguem.
ALTER TABLE law_workflow_transitions
  ADD COLUMN valid_from TIMESTAMP(3) NOT NULL DEFAULT '1970-01-02 00:00:00.000' AFTER name,
  ADD COLUMN valid_to TIMESTAMP(3) NULL DEFAULT NULL AFTER valid_from,
  ADD COLUMN changed_by_subject VARCHAR(190) NULL AFTER valid_to,
  ADD UNIQUE KEY law_workflow_transitions_route_version
    (organization_id, unit_id, space_id, workflow_id, from_state_id, to_state_id, valid_from),
  DROP INDEX law_workflow_transitions_route;
