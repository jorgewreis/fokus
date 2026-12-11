-- REI-718: a substituição criada a partir de um afastamento aponta para ele.
ALTER TABLE law_unit_substitutes
  ADD COLUMN absence_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER status;
