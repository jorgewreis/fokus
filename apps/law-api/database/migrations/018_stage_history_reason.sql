-- REI-521: why a change of stage happened, required when an item is cancelled.
ALTER TABLE law_work_item_stage_history
  ADD COLUMN reason VARCHAR(500) NULL AFTER to_state_id;
