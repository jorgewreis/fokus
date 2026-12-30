-- Indiciamento de quem está na posição de réu (Jorge, 29/12/2026): no inquérito, a pessoa é investigada até o ato do delegado. Só acrescenta uma coluna.
ALTER TABLE law_process_people ADD COLUMN indicted_on DATE NULL DEFAULT NULL AFTER provisional_id;
