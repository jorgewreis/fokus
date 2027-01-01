-- E-mail do cadastro nos avisos (Jorge, 01/01/2027). Só acrescenta colunas. account_address é o e-mail da conta no Fokus Cloud, já confirmado lá,
-- gravado a cada entrada no Law. A coluna source diz se o contato em uso é ele ('account') ou um que a pessoa digitou e confirmou por código ('typed').
ALTER TABLE law_message_contacts
  ADD COLUMN account_address VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL DEFAULT NULL,
  ADD COLUMN source VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'typed';

-- Quem já tinha retirado o e-mail não volta a receber: até aqui a retirada apagava a linha, e só a auditoria a guarda.
INSERT INTO law_message_contacts (organization_id, unit_id, issuer, subject, channel, address, source, enabled, verified_at)
SELECT events.organization_id, events.unit_id, events.actor_issuer, events.actor_subject, 'email', '', 'account', FALSE, MAX(events.occurred_at)
FROM law_audit_events AS events
LEFT JOIN law_message_contacts AS contact ON contact.organization_id = events.organization_id AND contact.unit_id = events.unit_id
  AND contact.issuer = events.actor_issuer AND contact.subject = events.actor_subject AND contact.channel = 'email'
WHERE events.action_code = 'message.contact.removed' AND contact.subject IS NULL
GROUP BY events.organization_id, events.unit_id, events.actor_issuer, events.actor_subject;
