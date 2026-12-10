-- REI-701: o tipo (réu, vítima, testemunha, advogado…) não faz parte do cadastro da pessoa, por decisão do Jorge
-- (10/12/2026): a mesma pessoa pode ter papéis diferentes em cada vínculo processual, que guardará o papel.
-- A coluna fica opcional e deixa de ser gravada, e os valores já existentes são preservados.
ALTER TABLE law_people
  MODIFY person_kind VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL;
