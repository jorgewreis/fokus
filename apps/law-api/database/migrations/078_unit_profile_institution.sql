-- REI-836: identidade institucional da unidade (tribunal, comarca, vara, código do órgão no CNJ, logotipo e e-mail),
-- projetada do Fokus Cloud no resumo da unidade. Migração só de expansão: colunas novas e opcionais, que a versão
-- anterior ignora. O logotipo é um endereço https validado na API, nunca um arquivo guardado no Law.
ALTER TABLE law_unit_profile
  ADD COLUMN court_name VARCHAR(160) NULL AFTER contact,
  ADD COLUMN comarca VARCHAR(120) NULL AFTER court_name,
  ADD COLUMN court_division VARCHAR(160) NULL AFTER comarca,
  ADD COLUMN cnj_organ_code VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER court_division,
  ADD COLUMN logo_url VARCHAR(500) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER cnj_organ_code,
  ADD COLUMN institutional_email VARCHAR(200) NULL AFTER logo_url;
