ALTER TABLE law_work_items
  ADD COLUMN assignment_origin VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER assignee_subject,
  ADD COLUMN assignment_pending BOOLEAN NOT NULL DEFAULT FALSE AFTER assignment_origin,
  ADD CONSTRAINT law_work_items_assignment_origin_ck CHECK (assignment_origin IS NULL
    OR assignment_origin IN ('manual', 'rule', 'lottery', 'self_claim'))
