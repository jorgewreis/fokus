-- REI-799: hierarquia entre órgãos. Uma pessoa jurídica pode apontar o órgão superior (uma delegacia pertence a um
-- departamento da Polícia Civil). Só pessoa jurídica tem órgão superior, e os dois ficam na mesma unidade: a chave
-- estrangeira composta com organization_id e unit_id impede o vínculo entre unidades. ON DELETE RESTRICT recusa excluir
-- um órgão que ainda tem subordinados.
-- O MySQL não aceita CHECK em coluna com ação de chave estrangeira. Por isso a API valida a natureza, o ciclo (um órgão
-- não pode ficar abaixo dele mesmo nem de um subordinado seu) e a profundidade máxima de 6 níveis antes de gravar.
ALTER TABLE law_people
  ADD COLUMN parent_person_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER trade_name,
  ADD KEY law_people_parent (organization_id, unit_id, parent_person_id),
  ADD CONSTRAINT law_people_parent_fk FOREIGN KEY (organization_id, unit_id, parent_person_id)
    REFERENCES law_people (organization_id, unit_id, person_id) ON DELETE RESTRICT
