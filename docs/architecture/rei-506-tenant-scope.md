# REI-506 — contexto de unidade e isolamento de consultas

## Fonte do contexto

O `issuer` e o `subject` vêm exclusivamente do ID token validado pelo verificador OIDC do Fokus
Cloud. A API procura um vínculo ativo para essa identidade e aceita a autenticação somente quando
há exatamente uma unidade ativa dentro de uma organização ativa. Nenhum claim de unidade, header,
parâmetro ou campo de formulário altera esse contexto. Sem vínculo ou com mais de um vínculo ativo,
o login falha fechado; não existe unidade padrão.

O contexto escolhido é gravado na sessão server-side. Cada leitura de sessão confirma que vínculo,
organização e unidade continuam ativos, fazendo uma suspensão invalidar sessões existentes.
`GET /auth/session` apenas informa o contexto atual para a interface.

## Escopo de consultas

Rotas autenticadas recebem uma `LawSession` validada em `request.lawSession`. Leituras, listagens,
inserções e atualizações de registros devem passar pelo `app.tenantScopedRepository`, que vincula
`organization_id` e `unit_id` a partir da sessão. Buscas por identificador incluem as duas chaves;
um registro ausente e um registro de outra unidade retornam o mesmo resultado. Inserções atribuem
ambas as chaves no servidor e atualizações não podem alterá-las. Identificadores SQL de tabela são
constantes `law_*` declaradas no código, e os demais valores são parâmetros SQL.

As tabelas `law_organizations`, `law_units` e `law_user_unit_assignments` contêm apenas a estrutura
necessária para selecionar o escopo autorizado. A migração não semeia organizações, usuários ou
vínculos. A ativação do primeiro usuário/unidade deve ser feita administrativamente com dados
sintéticos no ambiente autorizado do piloto.

## Limites da REI-506

Esta etapa não cria modelos de processos, pessoas, expedientes, RBAC, sigilo ou troca de unidade.
Esses contratos dependem de decisões e issues posteriores. Não altera `apps/law/`, não aponta para
bancos do legado e não autoriza dados reais nem publicação. O MySQL do Compose é privado à rede
local, persiste em volume de desenvolvimento e não publica porta no host.
