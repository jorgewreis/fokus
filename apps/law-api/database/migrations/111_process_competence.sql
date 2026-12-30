-- Competência de cada processo (Jorge, 29/12/2026). O padrão 'criminal' preenche os processos que já existem, todos de vara criminal, sem
-- reescrever a tabela por fora. O sistema sempre informa o valor no cadastro, inclusive o nulo, que é "ainda não definida".
ALTER TABLE law_processes
  ADD COLUMN competence_code VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'criminal' AFTER class_code;
