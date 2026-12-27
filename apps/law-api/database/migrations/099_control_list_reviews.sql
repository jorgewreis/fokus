-- Revisão das listas de controle (Jorge, 27/12/2026). Aditiva. Com setor responsável, a lista abre sozinha uma expedição de revisão para ele.
-- Sem setor, só destaca o que vence.
ALTER TABLE law_control_lists
  ADD COLUMN review_space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN review_sector_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD CONSTRAINT law_control_lists_review_ck CHECK ((review_space_id IS NULL) = (review_sector_id IS NULL));

-- A prorrogação é um ato próprio no histórico, distinto da correção de dados.
ALTER TABLE law_control_list_history
  DROP CHECK law_control_list_history_action_ck,
  ADD CONSTRAINT law_control_list_history_action_ck CHECK (action IN ('included', 'updated', 'renewed', 'closed'));

-- Uma expedição de revisão por registro, ou por prisão, em cada ciclo. O ciclo é a data-base de que a revisão é contada: prorrogar muda a data.
CREATE TABLE IF NOT EXISTS law_control_list_reviews (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  review_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  list_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  record_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  custody_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  base_on DATE NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  expedition_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  task_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  opened_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, review_id),
  UNIQUE KEY law_control_list_reviews_record (organization_id, unit_id, record_id, base_on),
  UNIQUE KEY law_control_list_reviews_custody (organization_id, unit_id, custody_id, base_on),
  UNIQUE KEY law_control_list_reviews_task (organization_id, unit_id, space_id, task_id),
  KEY law_control_list_reviews_list (organization_id, unit_id, list_id),
  CONSTRAINT law_control_list_reviews_list_fk FOREIGN KEY (organization_id, unit_id, list_id)
    REFERENCES law_control_lists (organization_id, unit_id, list_id) ON DELETE RESTRICT,
  CONSTRAINT law_control_list_reviews_record_fk FOREIGN KEY (organization_id, unit_id, record_id)
    REFERENCES law_control_list_records (organization_id, unit_id, record_id) ON DELETE RESTRICT,
  CONSTRAINT law_control_list_reviews_custody_fk FOREIGN KEY (organization_id, unit_id, custody_id)
    REFERENCES law_person_custodies (organization_id, unit_id, custody_id) ON DELETE RESTRICT,
  CONSTRAINT law_control_list_reviews_subject_ck CHECK ((record_id IS NULL) <> (custody_id IS NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
