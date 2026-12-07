-- REI-549: fundação aditiva para apontar eventos sem depender de relógio monotônico.
-- Não ativa distribuição e não reconstrói eventos anteriores.
-- Todas as gravações novas de reversão usam law_production_reversals.
-- A implantação requer drenar leitores e escritores antigos antes de ativar a regra.
-- O serviço recusa ativação com reversões legadas sem evento causal verificável.
CREATE TABLE IF NOT EXISTS law_work_item_stage_heads (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  work_item_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (organization_id, unit_id, space_id, work_item_id),
  CONSTRAINT law_stage_heads_item_fk FOREIGN KEY (organization_id, unit_id, space_id, work_item_id)
    REFERENCES law_work_items (organization_id, unit_id, space_id, work_item_id) ON DELETE RESTRICT,
  CONSTRAINT law_stage_heads_event_fk FOREIGN KEY (organization_id, unit_id, space_id, event_id)
    REFERENCES law_work_item_stage_history (organization_id, unit_id, space_id, event_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- A existência da linha indica reversão. O horário é informativo e pode anteceder a conclusão.
-- Para cada transição o serviço verifica mesmo item e causalidade sob bloqueio transacional.
-- Para leitura, também considerar completions.reversed_at legado até a migração operacional.
CREATE TABLE IF NOT EXISTS law_production_reversals (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  completion_event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  reversal_event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  reversed_at DATETIME(3) NOT NULL,
  PRIMARY KEY (organization_id, unit_id, space_id, completion_event_id),
  UNIQUE KEY law_prod_reversal_event (organization_id, unit_id, space_id, reversal_event_id),
  CONSTRAINT law_prod_reversal_completion_fk FOREIGN KEY (organization_id, unit_id, space_id, completion_event_id)
    REFERENCES law_production_completions (organization_id, unit_id, space_id, completion_event_id) ON DELETE RESTRICT,
  CONSTRAINT law_prod_reversal_event_fk FOREIGN KEY (organization_id, unit_id, space_id, reversal_event_id)
    REFERENCES law_work_item_stage_history (organization_id, unit_id, space_id, event_id) ON DELETE RESTRICT,
  CONSTRAINT law_prod_reversal_distinct_ck CHECK (reversal_event_id <> completion_event_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
