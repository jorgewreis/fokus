-- Remover um aviso do sino (Jorge, 29/12/2026). A linha fica: apagá-la liberaria a chave de repetição, e o mesmo aviso voltaria.
ALTER TABLE law_system_notices ADD COLUMN dismissed_at TIMESTAMP(3) NULL;
