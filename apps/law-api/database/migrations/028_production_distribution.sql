-- REI-549: fundação aditiva. Nenhuma configuração, pessoa ou produção histórica é criada aqui.
-- Os valores monetários não estão envolvidos: pesos e totais usam décimos de ponto inteiros.
CREATE TABLE IF NOT EXISTS law_production_policy_versions (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  policy_version_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  pending_limit INT UNSIGNED NOT NULL,
  complexity_weights_tenths JSON NOT NULL,
  task_priority_weights_tenths JSON NOT NULL,
  default_complexity_level TINYINT UNSIGNED NOT NULL,
  created_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, policy_version_id),
  CONSTRAINT law_prod_policy_unit_fk FOREIGN KEY (organization_id, unit_id)
    REFERENCES law_units (organization_id, unit_id) ON DELETE RESTRICT,
  CONSTRAINT law_prod_policy_creator_fk FOREIGN KEY (created_by_issuer, created_by_subject, organization_id, unit_id)
    REFERENCES law_user_unit_assignments (issuer, subject, organization_id, unit_id) ON DELETE RESTRICT,
  CONSTRAINT law_prod_policy_complexity_ck CHECK (default_complexity_level BETWEEN 1 AND 5),
  CONSTRAINT law_prod_policy_weights_ck CHECK (
    JSON_TYPE(complexity_weights_tenths) = 'OBJECT' AND JSON_TYPE(task_priority_weights_tenths) = 'OBJECT'
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Uma linha por unidade fornece ponto de serialização para seleção e alteração de política.
-- Sem linha ativa, a nova distribuição não está configurada e não deve operar.
CREATE TABLE IF NOT EXISTS law_production_policy_activation (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  policy_version_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  counting_starts_at DATETIME(3) NOT NULL,
  PRIMARY KEY (organization_id, unit_id),
  CONSTRAINT law_prod_activation_policy_fk FOREIGN KEY (organization_id, unit_id, policy_version_id)
    REFERENCES law_production_policy_versions (organization_id, unit_id, policy_version_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_production_eligibility (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  last_lottery_assignment_at DATETIME(3) NULL,
  PRIMARY KEY (organization_id, unit_id, issuer, subject),
  CONSTRAINT law_prod_eligibility_assignment_fk FOREIGN KEY (issuer, subject, organization_id, unit_id)
    REFERENCES law_user_unit_assignments (issuer, subject, organization_id, unit_id) ON DELETE RESTRICT,
  CONSTRAINT law_prod_eligibility_enabled_ck CHECK (enabled IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Ausência de linha equivale apenas à pontuação própria padrão 1. Complexidade segue a política.
CREATE TABLE IF NOT EXISTS law_work_item_production_values (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  work_item_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  task_points TINYINT UNSIGNED NOT NULL DEFAULT 1,
  complexity_level TINYINT UNSIGNED NULL,
  PRIMARY KEY (organization_id, unit_id, space_id, work_item_id),
  CONSTRAINT law_prod_values_item_fk FOREIGN KEY (organization_id, unit_id, space_id, work_item_id)
    REFERENCES law_work_items (organization_id, unit_id, space_id, work_item_id) ON DELETE RESTRICT,
  CONSTRAINT law_prod_values_points_ck CHECK (task_points BETWEEN 1 AND 5),
  CONSTRAINT law_prod_values_complexity_ck CHECK (complexity_level IS NULL OR complexity_level BETWEEN 1 AND 5)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Só conclusões com pessoa identificada originam crédito. O chamador registra a competência
-- e congela os cinco pesos de complexidade para permitir revisão usando valores históricos.
-- O item é obtido somente do evento referenciado. Na mesma transação o serviço valida ator,
-- estado concluído e unicidade de crédito ativo por item mediante bloqueio da tarefa.
CREATE TABLE IF NOT EXISTS law_production_completions (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  completion_event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  policy_version_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  credited_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  credited_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  competence_month DATE NOT NULL,
  completed_at DATETIME(3) NOT NULL,
  task_points TINYINT UNSIGNED NOT NULL,
  complexity_level TINYINT UNSIGNED NOT NULL,
  complexity_defaulted BOOLEAN NOT NULL,
  complexity_weights_tenths JSON NOT NULL,
  priority_weight_tenths INT UNSIGNED NOT NULL,
  legal_priority_count INT UNSIGNED NOT NULL,
  reversed_at DATETIME(3) NULL,
  PRIMARY KEY (organization_id, unit_id, space_id, completion_event_id),
  KEY law_prod_by_person_month (organization_id, unit_id, credited_issuer, credited_subject, competence_month, reversed_at),
  CONSTRAINT law_prod_completion_event_fk FOREIGN KEY (organization_id, unit_id, space_id, completion_event_id)
    REFERENCES law_work_item_stage_history (organization_id, unit_id, space_id, event_id) ON DELETE RESTRICT,
  CONSTRAINT law_prod_completion_policy_fk FOREIGN KEY (organization_id, unit_id, policy_version_id)
    REFERENCES law_production_policy_versions (organization_id, unit_id, policy_version_id) ON DELETE RESTRICT,
  CONSTRAINT law_prod_completion_credit_fk FOREIGN KEY (credited_issuer, credited_subject, organization_id, unit_id)
    REFERENCES law_user_unit_assignments (issuer, subject, organization_id, unit_id) ON DELETE RESTRICT,
  CONSTRAINT law_prod_completion_points_ck CHECK (task_points BETWEEN 1 AND 5),
  CONSTRAINT law_prod_completion_complexity_ck CHECK (complexity_level BETWEEN 1 AND 5),
  CONSTRAINT law_prod_completion_default_ck CHECK (complexity_defaulted IN (0, 1)),
  CONSTRAINT law_prod_completion_month_ck CHECK (DAYOFMONTH(competence_month) = 1),
  CONSTRAINT law_prod_completion_weights_ck CHECK (JSON_TYPE(complexity_weights_tenths) = 'OBJECT'),
  CONSTRAINT law_prod_completion_reverse_ck CHECK (reversed_at IS NULL OR reversed_at >= completed_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Correções guardam os valores resultantes, não novos pesos: o cálculo usa os pesos congelados na conclusão.
CREATE TABLE IF NOT EXISTS law_production_score_revisions (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  completion_event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  revision_number INT UNSIGNED NOT NULL,
  complexity_level TINYINT UNSIGNED NOT NULL,
  task_points TINYINT UNSIGNED NOT NULL,
  actor_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  actor_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  revised_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, completion_event_id, revision_number),
  CONSTRAINT law_prod_revision_completion_fk FOREIGN KEY (organization_id, unit_id, space_id, completion_event_id)
    REFERENCES law_production_completions (organization_id, unit_id, space_id, completion_event_id) ON DELETE RESTRICT,
  CONSTRAINT law_prod_revision_actor_fk FOREIGN KEY (actor_issuer, actor_subject, organization_id, unit_id)
    REFERENCES law_user_unit_assignments (issuer, subject, organization_id, unit_id) ON DELETE RESTRICT,
  CONSTRAINT law_prod_revision_level_ck CHECK (complexity_level BETWEEN 1 AND 5),
  CONSTRAINT law_prod_revision_points_ck CHECK (task_points BETWEEN 1 AND 5),
  CONSTRAINT law_prod_revision_number_ck CHECK (revision_number > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
