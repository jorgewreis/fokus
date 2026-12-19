-- REI-830: fuso de cada unidade. Os cortes de dia do servidor (vencidas, vencem hoje, filtros de prazo, histórico e
-- retrato da Central, relatórios e avisos) passam a usar este fuso. Migração só aditiva: a versão anterior não lê a
-- coluna, e toda unidade existente fica com o fuso que já valia (America/Bahia).
-- O valor é um nome IANA validado na leitura: um nome desconhecido volta ao padrão.
ALTER TABLE law_units
  ADD COLUMN time_zone VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'America/Bahia' AFTER display_name;
