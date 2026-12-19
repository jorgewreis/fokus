-- contrato: a chave única (issuer, subject, cpf_hash) fazia cada login substituir o anterior, e Minhas sessões (REI-845)
-- precisa listar várias. A versão anterior continua funcionando sem ela, porque só passa a gravar uma linha por login.
-- A chave estrangeira da identidade usa law_sessions_identity, criada na 085, e não depende mais desta.
ALTER TABLE law_sessions DROP INDEX law_sessions_subject_cpf;
