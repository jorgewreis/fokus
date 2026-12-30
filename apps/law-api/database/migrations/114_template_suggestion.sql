-- Modelo de expedição publicado a partir de uma sugestão de competência (Jorge, 29/12/2026): guarda qual, para ela não ser oferecida de novo. Só acrescenta uma coluna.
ALTER TABLE law_expedition_templates ADD COLUMN suggestion_key VARCHAR(60) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT NULL;
