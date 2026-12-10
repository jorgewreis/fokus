-- REI-662: fluxo próprio por modelo de tarefa. Cada etapa passa a ter natureza (comum, assinatura ou envio), exigência de comprovante e as etapas para as quais pode seguir. A coluna transitions guarda as posições de destino, e 0 significa Concluída. Nula mantém o fluxo linear anterior, que volta uma etapa e avança uma.
ALTER TABLE law_task_model_stages
  ADD COLUMN nature VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'common' AFTER notify,
  ADD COLUMN requires_proof BOOLEAN NOT NULL DEFAULT FALSE AFTER nature,
  ADD COLUMN transitions JSON NULL AFTER requires_proof,
  ADD CONSTRAINT law_task_model_stages_nature_ck CHECK (nature IN ('common', 'signature', 'dispatch')),
  ADD CONSTRAINT law_task_model_stages_proof_ck CHECK (requires_proof = FALSE OR nature <> 'common');
