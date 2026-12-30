INSERT INTO law_organizations (organization_id, display_name, status)
VALUES ('synthetic-org', 'Synthetic Test Organization', 'active');

INSERT INTO law_units (organization_id, unit_id, display_name, status) VALUES
  ('synthetic-org', 'synthetic-unit', 'Synthetic Unit One', 'active'),
  ('synthetic-org', 'other-unit', 'Synthetic Unit Two', 'active');

INSERT INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id, status) VALUES
  ('https://cloud.synthetic.test', 'lead-synthetic', 'synthetic-org', 'synthetic-unit', 'active'),
  ('https://cloud.synthetic.test', 'server-synthetic', 'synthetic-org', 'synthetic-unit', 'active'),
  ('https://cloud.synthetic.test', 'lead-synthetic', 'synthetic-org', 'other-unit', 'active'),
  ('https://cloud.synthetic.test', 'server-synthetic', 'synthetic-org', 'other-unit', 'active');

INSERT INTO law_user_unit_roles (issuer, subject, organization_id, unit_id, role_code, status) VALUES
  ('https://cloud.synthetic.test', 'lead-synthetic', 'synthetic-org', 'synthetic-unit', 'lead', 'active'),
  ('https://cloud.synthetic.test', 'server-synthetic', 'synthetic-org', 'synthetic-unit', 'server', 'active'),
  ('https://cloud.synthetic.test', 'lead-synthetic', 'synthetic-org', 'other-unit', 'lead', 'active'),
  ('https://cloud.synthetic.test', 'server-synthetic', 'synthetic-org', 'other-unit', 'server', 'active');

INSERT INTO law_user_unit_role_profiles (issuer, subject, organization_id, unit_id, profile_key, role_code) VALUES
  ('https://cloud.synthetic.test', 'lead-synthetic', 'synthetic-org', 'synthetic-unit', 'lead', 'lead'),
  ('https://cloud.synthetic.test', 'server-synthetic', 'synthetic-org', 'synthetic-unit', 'server', 'server'),
  ('https://cloud.synthetic.test', 'lead-synthetic', 'synthetic-org', 'other-unit', 'lead', 'lead'),
  ('https://cloud.synthetic.test', 'server-synthetic', 'synthetic-org', 'other-unit', 'server', 'server');

INSERT INTO law_module_entitlements (organization_id, module_code, status)
VALUES ('synthetic-org', 'fokus_law', 'active');

INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status) VALUES
  ('synthetic-org', 'synthetic-unit', 'space-synthetic', 'synthetic', 'Synthetic Workspace', 'active'),
  ('synthetic-org', 'other-unit', 'space-synthetic', 'synthetic', 'Synthetic Workspace', 'active');

INSERT INTO law_workflows (organization_id, unit_id, space_id, workflow_id, code, name, status) VALUES
  ('synthetic-org', 'synthetic-unit', 'space-synthetic', 'workflow-synthetic', 'default', 'Synthetic Workflow', 'active'),
  ('synthetic-org', 'other-unit', 'space-synthetic', 'workflow-synthetic', 'default', 'Synthetic Workflow', 'active');

INSERT INTO law_workflow_states (organization_id, unit_id, space_id, workflow_id, state_id, code, name, category, position, is_terminal) VALUES
  ('synthetic-org', 'synthetic-unit', 'space-synthetic', 'workflow-synthetic', 'state-open', 'open', 'Open', 'open', 1, FALSE),
  ('synthetic-org', 'other-unit', 'space-synthetic', 'workflow-synthetic', 'state-open', 'open', 'Open', 'open', 1, FALSE);

INSERT INTO law_work_item_types (organization_id, unit_id, space_id, item_type_id, workflow_id, code, name, status) VALUES
  ('synthetic-org', 'synthetic-unit', 'space-synthetic', 'type-synthetic', 'workflow-synthetic', 'task', 'Synthetic Task', 'active'),
  ('synthetic-org', 'other-unit', 'space-synthetic', 'type-synthetic', 'workflow-synthetic', 'task', 'Synthetic Task', 'active');

INSERT INTO law_work_items (organization_id, unit_id, space_id, work_item_id, item_type_id, workflow_id, state_id, title, confidentiality_level, assignee_issuer, assignee_subject) VALUES
  ('synthetic-org', 'synthetic-unit', 'space-synthetic', 'work-synthetic', 'type-synthetic', 'workflow-synthetic', 'state-open', 'Synthetic document review', 3, 'https://cloud.synthetic.test', 'server-synthetic'),
  ('synthetic-org', 'other-unit', 'space-synthetic', 'work-synthetic', 'type-synthetic', 'workflow-synthetic', 'state-open', 'Other-unit synthetic document review', 5, 'https://cloud.synthetic.test', 'server-synthetic');

INSERT INTO law_unit_competences (organization_id, unit_id, competence_code) VALUES
  ('synthetic-org', 'synthetic-unit', 'criminal'),
  ('synthetic-org', 'other-unit', 'criminal');
