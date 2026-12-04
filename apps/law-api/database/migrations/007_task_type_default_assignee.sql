ALTER TABLE law_work_item_types
  ADD COLUMN default_assignee_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NULL
    AFTER default_assignment_mode,
  ADD COLUMN default_assignee_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL
    AFTER default_assignee_issuer,
  ADD CONSTRAINT law_work_item_types_default_assignee_fk
    FOREIGN KEY (default_assignee_issuer, default_assignee_subject, organization_id, unit_id)
    REFERENCES law_user_unit_assignments (issuer, subject, organization_id, unit_id),
  ADD CONSTRAINT law_work_item_types_default_assignee_ck
    CHECK ((default_assignee_issuer IS NULL) = (default_assignee_subject IS NULL));
