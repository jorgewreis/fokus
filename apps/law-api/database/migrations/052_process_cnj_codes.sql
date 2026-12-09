-- REI-667: guarda o código CNJ (tabela unificada) da classe e dos assuntos junto aos nomes, para revalidar e rastrear.
-- Códigos antigos ficam nulos: só passam a existir quando o cadastro ou a correção informa o código.
ALTER TABLE law_processes ADD COLUMN class_code INT UNSIGNED NULL AFTER class_name;
ALTER TABLE law_process_subjects ADD COLUMN subject_code INT UNSIGNED NULL AFTER subject_name;
