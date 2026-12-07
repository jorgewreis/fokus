ALTER TABLE law_cnj_table_items
  MODIFY COLUMN kind ENUM('class', 'subject', 'movement') NOT NULL
