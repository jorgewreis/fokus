-- Papel de autor (Jorge, 30/12/2026, Juizado Especial Cível): a posição de quem pede, no processo cível. Só amplia os papéis aceitos.
ALTER TABLE law_process_people
  DROP CHECK law_process_people_role_ck,
  ADD CONSTRAINT law_process_people_role_ck CHECK (role_code IN ('defendant', 'victim', 'defense_witness', 'prosecution_witness',
    'public_defender', 'defense_lawyer', 'prosecutor', 'private_prosecutor', 'interested_third_party', 'claimant'));
