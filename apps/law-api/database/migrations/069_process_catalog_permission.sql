-- REI-702: Setores passam a ter permissão própria, process.catalog.manage, separada de work.catalog.manage (Expedições).
-- Quem tinha work.catalog.manage continua gerenciando Setores: a nova permissão é copiada dos perfis e das pessoas que a tinham.
-- Perfis base administrador, magistrado e chefia já herdam a nova permissão, então só entram aqui os ajustes por perfil.
INSERT INTO law_unit_role_profile_permission_overrides (organization_id, unit_id, profile_code, permission_code, effect)
SELECT o.organization_id, o.unit_id, o.profile_code, 'process.catalog.manage', o.effect
FROM law_unit_role_profile_permission_overrides AS o
JOIN law_unit_role_profiles AS p
  ON p.organization_id = o.organization_id AND p.unit_id = o.unit_id AND p.profile_code = o.profile_code
WHERE o.permission_code = 'work.catalog.manage'
  AND ((o.effect = 'grant' AND p.base_role = 'server')
    OR (o.effect = 'deny' AND p.base_role IN ('administrator', 'judge', 'lead')))
ON DUPLICATE KEY UPDATE effect = VALUES(effect);

-- Ajustes feitos diretamente numa pessoa (conceder ou negar) seguem a mesma regra.
INSERT INTO law_user_permission_overrides (issuer, subject, organization_id, unit_id, permission_code, effect)
SELECT issuer, subject, organization_id, unit_id, 'process.catalog.manage', effect
FROM law_user_permission_overrides
WHERE permission_code = 'work.catalog.manage'
ON DUPLICATE KEY UPDATE effect = VALUES(effect);
