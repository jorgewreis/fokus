-- Retrato diário por pessoa da Central (uma linha por responsável, espaço e dia) e remoção de `mine` do retrato da unidade,
-- que não pode representar "minhas tarefas" sem chave por pessoa. Migração 034 ainda não aplicada no banco da Vara.
ALTER TABLE law_central_daily_snapshots DROP COLUMN mine;

CREATE TABLE IF NOT EXISTS law_central_daily_person_snapshots (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  assignee_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  assignee_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  snapshot_day DATE NOT NULL,
  open_tasks INT UNSIGNED NOT NULL,
  overdue INT UNSIGNED NOT NULL,
  due_today INT UNSIGNED NOT NULL,
  pending_confirmation INT UNSIGNED NOT NULL,
  captured_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, assignee_issuer, assignee_subject, snapshot_day),
  CONSTRAINT law_central_person_snapshots_space_fk FOREIGN KEY (organization_id, unit_id, space_id)
    REFERENCES law_work_spaces (organization_id, unit_id, space_id) ON DELETE RESTRICT,
  CONSTRAINT law_central_person_snapshots_assignment_fk FOREIGN KEY (assignee_issuer, assignee_subject, organization_id, unit_id)
    REFERENCES law_user_unit_assignments (issuer, subject, organization_id, unit_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
