# REI-528 — auditoria imutável de ações e consultas

## O que é registrado

Cada evento em `law_audit_events` tem identidade (quem), data e hora, código da ação e recurso (o quê), organização e unidade.

- **Antes e depois:** além das edições de tarefa e expedição, que já guardavam os dois valores, passam a guardar o anterior: permissões de perfil, perfil e situação de pessoa, substituição, atribuição de tarefa, responsável padrão do tipo, pesos de ordenação, inclusão e retirada em processo sigiloso.
- **Acesso a sigiloso:** além das leituras de detalhe, as listagens de tarefas e de expedições registram um `process.content.accessed` por processo de grau 2 ou superior devolvido (`source` `task.list` ou `expedition.list`). O evento não copia conteúdo.
- **Inclusão e retirada de pessoas:** `process.inclusion.granted`, `.revoked` e `.autogranted`.

## Proteção contra alteração

A migração `022` cria gatilhos que recusam `UPDATE` e `DELETE` na tabela. A correção de um registro é um novo evento.

Limites, a tratar na infraestrutura (REI-534):

- Os gatilhos não impedem `TRUNCATE`, `DROP` nem a remoção do próprio gatilho. A conta usada pela aplicação não deve ter `DROP`, `ALTER` nem `TRIGGER`; migrações rodam com conta separada.
- Com log binário ativo, a conta de migração precisa de `log_bin_trust_function_creators=1` no servidor ou de privilégio equivalente. Sem isso a migração falha e nada é registrado como aplicado.
- Cópia de segurança, retenção e expurgo seguem sem política aprovada.

## Verificação

Integração em MySQL isolado: alteração e remoção recusadas; mudança de permissões guarda o conjunto anterior.
