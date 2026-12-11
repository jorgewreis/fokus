-- REI-705 e REI-746, ajustes da revisão de 11/12/2026.
-- Telefone antigo sem DDD (8 dígitos de fixo ou 9 de celular) recebe o DDD 73, para não travar a edição da pessoa pela validação nova.
UPDATE law_person_phones SET phone_number = CONCAT('73', phone_number)
WHERE phone_number REGEXP '^[2-5][0-9]{7}$' OR phone_number REGEXP '^9[0-9]{8}$';

-- A categoria que a migração 071 deixou vazia sai do número agora completo, só com DDD válido.
UPDATE law_person_phones SET category = 'mobile'
WHERE category IS NULL AND phone_number REGEXP '^(11|12|13|14|15|16|17|18|19|21|22|24|27|28|31|32|33|34|35|37|38|41|42|43|44|45|46|47|48|49|51|53|54|55|61|62|63|64|65|66|67|68|69|71|73|74|75|77|79|81|82|83|84|85|86|87|88|89|91|92|93|94|95|96|97|98|99)9[0-9]{8}$';
UPDATE law_person_phones SET category = 'landline'
WHERE category IS NULL AND phone_number REGEXP '^(11|12|13|14|15|16|17|18|19|21|22|24|27|28|31|32|33|34|35|37|38|41|42|43|44|45|46|47|48|49|51|53|54|55|61|62|63|64|65|66|67|68|69|71|73|74|75|77|79|81|82|83|84|85|86|87|88|89|91|92|93|94|95|96|97|98|99)[2-5][0-9]{7}$';

-- Excluir contato passa a ter permissão própria, person.delete. Por padrão só a magistrada e a chefia a têm, pelo perfil base.
-- Quem estava impedido de gerenciar contatos (efeito deny em person.manage) fica impedido também de excluir.
INSERT INTO law_unit_role_profile_permission_overrides (organization_id, unit_id, profile_code, permission_code, effect)
SELECT organization_id, unit_id, profile_code, 'person.delete', 'deny'
FROM law_unit_role_profile_permission_overrides
WHERE permission_code = 'person.manage' AND effect = 'deny'
ON DUPLICATE KEY UPDATE effect = VALUES(effect);

INSERT INTO law_user_permission_overrides (issuer, subject, organization_id, unit_id, permission_code, effect)
SELECT issuer, subject, organization_id, unit_id, 'person.delete', 'deny'
FROM law_user_permission_overrides
WHERE permission_code = 'person.manage' AND effect = 'deny'
ON DUPLICATE KEY UPDATE effect = VALUES(effect);
