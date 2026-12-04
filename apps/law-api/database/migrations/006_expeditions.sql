ALTER TABLE law_work_items
  ADD COLUMN process_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER title,
  ADD COLUMN origin VARCHAR(120) NOT NULL DEFAULT '' AFTER process_id,
  ADD COLUMN priority ENUM('low', 'medium', 'high', 'urgent', 'critical') NOT NULL DEFAULT 'medium' AFTER origin,
  ADD KEY law_work_items_process (organization_id, unit_id, process_id, work_item_id),
  ADD CONSTRAINT law_work_items_process_fk FOREIGN KEY (organization_id, unit_id, process_id)
    REFERENCES law_processes (organization_id, unit_id, process_id) ON DELETE RESTRICT;

ALTER TABLE law_work_items
  ADD CONSTRAINT law_work_items_origin_ck CHECK (CHAR_LENGTH(origin) <= 120);
