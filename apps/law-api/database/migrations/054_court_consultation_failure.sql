-- REI-651: guarda a causa da última falha da consulta externa, para a tela explicar por que não respondeu.
-- Limpa quando uma consulta dá certo. Falha da fonte nunca é tratada como inexistência do processo.
ALTER TABLE law_court_consultations ADD COLUMN last_error VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER has_news;
