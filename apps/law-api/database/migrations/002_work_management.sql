CREATE TABLE IF NOT EXISTS law_work_spaces (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  code VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name VARCHAR(160) NOT NULL,
  status ENUM('active', 'archived') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id),
  UNIQUE KEY law_work_spaces_code (organization_id, unit_id, code),
  CONSTRAINT law_work_spaces_unit_fk FOREIGN KEY (organization_id, unit_id)
    REFERENCES law_units (organization_id, unit_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_workflows (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  workflow_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  code VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name VARCHAR(160) NOT NULL,
  status ENUM('active', 'archived') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, workflow_id),
  UNIQUE KEY law_workflows_code (organization_id, unit_id, space_id, code),
  CONSTRAINT law_workflows_space_fk FOREIGN KEY (organization_id, unit_id, space_id)
    REFERENCES law_work_spaces (organization_id, unit_id, space_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_workflow_states (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  workflow_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  state_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  code VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name VARCHAR(120) NOT NULL,
  category ENUM('open', 'active', 'completed', 'cancelled') NOT NULL,
  position SMALLINT UNSIGNED NOT NULL,
  is_terminal BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, workflow_id, state_id),
  UNIQUE KEY law_workflow_states_code (organization_id, unit_id, space_id, workflow_id, code),
  UNIQUE KEY law_workflow_states_position (organization_id, unit_id, space_id, workflow_id, position),
  CONSTRAINT law_workflow_states_workflow_fk FOREIGN KEY (organization_id, unit_id, space_id, workflow_id)
    REFERENCES law_workflows (organization_id, unit_id, space_id, workflow_id) ON DELETE RESTRICT,
  CONSTRAINT law_workflow_states_terminal_category_ck CHECK (
    (is_terminal = TRUE AND category IN ('completed', 'cancelled'))
    OR (is_terminal = FALSE AND category IN ('open', 'active'))
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_workflow_transitions (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  workflow_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  transition_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  from_state_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  to_state_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  code VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name VARCHAR(120) NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, workflow_id, transition_id),
  UNIQUE KEY law_workflow_transitions_route (organization_id, unit_id, space_id, workflow_id, from_state_id, to_state_id),
  CONSTRAINT law_workflow_transitions_from_fk FOREIGN KEY (organization_id, unit_id, space_id, workflow_id, from_state_id)
    REFERENCES law_workflow_states (organization_id, unit_id, space_id, workflow_id, state_id) ON DELETE RESTRICT,
  CONSTRAINT law_workflow_transitions_to_fk FOREIGN KEY (organization_id, unit_id, space_id, workflow_id, to_state_id)
    REFERENCES law_workflow_states (organization_id, unit_id, space_id, workflow_id, state_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_work_item_types (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  item_type_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  workflow_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  code VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name VARCHAR(120) NOT NULL,
  requires_assignee BOOLEAN NOT NULL DEFAULT FALSE,
  requires_due_date BOOLEAN NOT NULL DEFAULT FALSE,
  completion_policy ENUM('manual', 'all_children_of_type_terminal') NOT NULL DEFAULT 'manual',
  completion_child_type_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  status ENUM('active', 'archived') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, item_type_id),
  UNIQUE KEY law_work_item_types_code (organization_id, unit_id, space_id, code),
  UNIQUE KEY law_work_item_types_workflow (organization_id, unit_id, space_id, item_type_id, workflow_id),
  CONSTRAINT law_work_item_types_space_fk FOREIGN KEY (organization_id, unit_id, space_id)
    REFERENCES law_work_spaces (organization_id, unit_id, space_id) ON DELETE RESTRICT,
  CONSTRAINT law_work_item_types_workflow_fk FOREIGN KEY (organization_id, unit_id, space_id, workflow_id)
    REFERENCES law_workflows (organization_id, unit_id, space_id, workflow_id) ON DELETE RESTRICT,
  CONSTRAINT law_work_item_types_completion_child_fk FOREIGN KEY (organization_id, unit_id, space_id, completion_child_type_id)
    REFERENCES law_work_item_types (organization_id, unit_id, space_id, item_type_id) ON DELETE RESTRICT,
  CONSTRAINT law_work_item_types_completion_policy_ck CHECK (
    (completion_policy = 'manual' AND completion_child_type_id IS NULL)
    OR (completion_policy = 'all_children_of_type_terminal'
      AND completion_child_type_id IS NOT NULL AND completion_child_type_id <> item_type_id)
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_work_item_hierarchy_rules (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  hierarchy_rule_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  parent_item_type_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  child_item_type_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  relationship_code VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  min_children SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  max_children SMALLINT UNSIGNED NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, hierarchy_rule_id),
  UNIQUE KEY law_work_item_hierarchy_pair (organization_id, unit_id, space_id, parent_item_type_id, child_item_type_id),
  UNIQUE KEY law_work_item_hierarchy_rule_types (organization_id, unit_id, space_id, hierarchy_rule_id, parent_item_type_id, child_item_type_id),
  CONSTRAINT law_work_item_hierarchy_parent_fk FOREIGN KEY (organization_id, unit_id, space_id, parent_item_type_id)
    REFERENCES law_work_item_types (organization_id, unit_id, space_id, item_type_id) ON DELETE RESTRICT,
  CONSTRAINT law_work_item_hierarchy_child_fk FOREIGN KEY (organization_id, unit_id, space_id, child_item_type_id)
    REFERENCES law_work_item_types (organization_id, unit_id, space_id, item_type_id) ON DELETE RESTRICT,
  CONSTRAINT law_work_item_hierarchy_count_ck CHECK (max_children IS NULL OR max_children >= min_children),
  CONSTRAINT law_work_item_hierarchy_not_self_ck CHECK (parent_item_type_id <> child_item_type_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_custom_field_definitions (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  field_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  code VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name VARCHAR(120) NOT NULL,
  field_type ENUM('text', 'integer', 'decimal', 'date', 'boolean', 'single_select', 'multi_select') NOT NULL,
  is_required BOOLEAN NOT NULL DEFAULT FALSE,
  definition_json JSON NOT NULL,
  status ENUM('active', 'archived') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, field_id),
  UNIQUE KEY law_custom_field_definitions_code (organization_id, unit_id, space_id, code),
  CONSTRAINT law_custom_field_definitions_space_fk FOREIGN KEY (organization_id, unit_id, space_id)
    REFERENCES law_work_spaces (organization_id, unit_id, space_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_custom_field_item_types (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  field_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  item_type_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, field_id, item_type_id),
  CONSTRAINT law_custom_field_item_types_field_fk FOREIGN KEY (organization_id, unit_id, space_id, field_id)
    REFERENCES law_custom_field_definitions (organization_id, unit_id, space_id, field_id) ON DELETE RESTRICT,
  CONSTRAINT law_custom_field_item_types_type_fk FOREIGN KEY (organization_id, unit_id, space_id, item_type_id)
    REFERENCES law_work_item_types (organization_id, unit_id, space_id, item_type_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_work_boards (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  board_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  code VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name VARCHAR(120) NOT NULL,
  board_kind ENUM('kanban', 'list', 'backlog') NOT NULL,
  filter_definition JSON NOT NULL,
  status ENUM('active', 'archived') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, board_id),
  UNIQUE KEY law_work_boards_code (organization_id, unit_id, space_id, code),
  CONSTRAINT law_work_boards_space_fk FOREIGN KEY (organization_id, unit_id, space_id)
    REFERENCES law_work_spaces (organization_id, unit_id, space_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_work_board_columns (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  board_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  column_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  workflow_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  state_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  code VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name VARCHAR(120) NOT NULL,
  position SMALLINT UNSIGNED NOT NULL,
  column_kind ENUM('workflow_state', 'backlog') NOT NULL,
  PRIMARY KEY (organization_id, unit_id, space_id, board_id, column_id),
  UNIQUE KEY law_work_board_columns_position (organization_id, unit_id, space_id, board_id, position),
  CONSTRAINT law_work_board_columns_board_fk FOREIGN KEY (organization_id, unit_id, space_id, board_id)
    REFERENCES law_work_boards (organization_id, unit_id, space_id, board_id) ON DELETE RESTRICT,
  CONSTRAINT law_work_board_columns_state_fk FOREIGN KEY (organization_id, unit_id, space_id, workflow_id, state_id)
    REFERENCES law_workflow_states (organization_id, unit_id, space_id, workflow_id, state_id) ON DELETE RESTRICT,
  CONSTRAINT law_work_board_columns_kind_ck CHECK (
    (column_kind = 'workflow_state' AND workflow_id IS NOT NULL AND state_id IS NOT NULL)
    OR (column_kind = 'backlog' AND workflow_id IS NULL AND state_id IS NULL)
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_work_items (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  work_item_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  item_type_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  workflow_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  state_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  parent_item_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  parent_item_type_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  hierarchy_rule_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  title VARCHAR(500) NOT NULL,
  confidentiality_level TINYINT UNSIGNED NOT NULL,
  assignee_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NULL,
  assignee_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  due_at DATETIME(3) NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, work_item_id),
  UNIQUE KEY law_work_items_type_key (organization_id, unit_id, space_id, work_item_id, item_type_id),
  KEY law_work_items_type_workflow (organization_id, unit_id, space_id, item_type_id, workflow_id),
  KEY law_work_items_workflow_state (organization_id, unit_id, space_id, workflow_id, state_id),
  KEY law_work_items_type_state (organization_id, unit_id, space_id, item_type_id, state_id, work_item_id),
  KEY law_work_items_parent (organization_id, unit_id, space_id, parent_item_id, parent_item_type_id),
  KEY law_work_items_hierarchy_rule (organization_id, unit_id, space_id, hierarchy_rule_id, parent_item_type_id, item_type_id),
  KEY law_work_items_assignee_due (organization_id, unit_id, assignee_issuer, assignee_subject, due_at),
  KEY law_work_items_due (organization_id, unit_id, due_at, work_item_id),
  KEY law_work_items_confidentiality (organization_id, unit_id, confidentiality_level, work_item_id),
  CONSTRAINT law_work_items_space_fk FOREIGN KEY (organization_id, unit_id, space_id)
    REFERENCES law_work_spaces (organization_id, unit_id, space_id) ON DELETE RESTRICT,
  CONSTRAINT law_work_items_type_workflow_fk FOREIGN KEY (organization_id, unit_id, space_id, item_type_id, workflow_id)
    REFERENCES law_work_item_types (organization_id, unit_id, space_id, item_type_id, workflow_id) ON DELETE RESTRICT,
  CONSTRAINT law_work_items_state_fk FOREIGN KEY (organization_id, unit_id, space_id, workflow_id, state_id)
    REFERENCES law_workflow_states (organization_id, unit_id, space_id, workflow_id, state_id) ON DELETE RESTRICT,
  CONSTRAINT law_work_items_parent_fk FOREIGN KEY (organization_id, unit_id, space_id, parent_item_id, parent_item_type_id)
    REFERENCES law_work_items (organization_id, unit_id, space_id, work_item_id, item_type_id) ON DELETE RESTRICT,
  CONSTRAINT law_work_items_hierarchy_rule_fk FOREIGN KEY (
    organization_id, unit_id, space_id, hierarchy_rule_id, parent_item_type_id, item_type_id
  ) REFERENCES law_work_item_hierarchy_rules (
    organization_id, unit_id, space_id, hierarchy_rule_id, parent_item_type_id, child_item_type_id
  ) ON DELETE RESTRICT,
  CONSTRAINT law_work_items_assignee_fk FOREIGN KEY (assignee_issuer, assignee_subject, organization_id, unit_id)
    REFERENCES law_user_unit_assignments (issuer, subject, organization_id, unit_id) ON DELETE RESTRICT,
  CONSTRAINT law_work_items_parent_shape_ck CHECK (
    (parent_item_id IS NULL AND parent_item_type_id IS NULL AND hierarchy_rule_id IS NULL)
    OR (parent_item_id IS NOT NULL AND parent_item_type_id IS NOT NULL AND hierarchy_rule_id IS NOT NULL)
  ),
  CONSTRAINT law_work_items_assignee_shape_ck CHECK (
    (assignee_issuer IS NULL AND assignee_subject IS NULL)
    OR (assignee_issuer IS NOT NULL AND assignee_subject IS NOT NULL)
  ),
  CONSTRAINT law_work_items_confidentiality_ck CHECK (confidentiality_level BETWEEN 0 AND 5)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_work_item_custom_values (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  space_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  work_item_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  item_type_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  field_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  value_json JSON NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, space_id, work_item_id, field_id),
  CONSTRAINT law_work_item_custom_values_item_fk FOREIGN KEY (organization_id, unit_id, space_id, work_item_id, item_type_id)
    REFERENCES law_work_items (organization_id, unit_id, space_id, work_item_id, item_type_id) ON DELETE RESTRICT,
  CONSTRAINT law_work_item_custom_values_field_fk FOREIGN KEY (organization_id, unit_id, space_id, field_id, item_type_id)
    REFERENCES law_custom_field_item_types (organization_id, unit_id, space_id, field_id, item_type_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
