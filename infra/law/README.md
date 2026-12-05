# Runtime isolado do Fokus Law

Este diretório descreve e concentra a configuração do piloto Next.js/Fastify. O piloto deve executar e publicar de forma independente de `apps/law/` (scaffold Laravel histórico) e `apps/cloud/` (Fokus Cloud). Não apontar este ambiente para serviços, bancos, credenciais, DNS ou publicação do legado.

## Desenvolvimento local

- A interface usa `127.0.0.1:3400`; a API fica privada em `law-api:3401` e passa pelo caminho local `/api/`.
- Copie `apps/law-web/.env.example` e `apps/law-api/.env.example` para arquivos locais `.env` nos respectivos apps.
- Instale as dependências do workspace na máquina de desenvolvimento com `npm install --package-lock=false`.
- Configure valores locais sintéticos para `LAW_DATABASE_PASSWORD` e `LAW_DATABASE_ROOT_PASSWORD` em `infra/law/.env`; o Compose inicia um MySQL privado e aplica as migrações do piloto antes de iniciar a API.
- Copie `infra/law/.env.example` para `infra/law/.env` e inicie com `docker compose --env-file infra/law/.env -f infra/law/compose.yaml up`.
- Em Linux, configure `LOCAL_UID`/`LOCAL_GID` com o usuário dono do checkout se ele não for `1000:1000`; os processos do container rodam sem root.
- O Compose cria uma rede interna para Next.js e Fastify, sem saída externa. Um proxy Nginx sem masquerade na rede de ingresso publica somente `127.0.0.1:3400`; a API não tem porta publicada no host.
- Os containers usam o `node_modules` local somente para leitura. A montagem inclui apenas os dois apps novos e os pacotes compartilhados necessários, sem montar o código de Laravel, Cloud ou Styles.
- Os exemplos são somente para desenvolvimento com dados sintéticos. Não inclua segredos em `.env.example` ou no Git.
- A API cria sessões somente para uma identidade Cloud verificada que tenha exatamente um vínculo ativo com organização e unidade. Não há unidade padrão ou vínculo inicial criado pela migração; o cadastro de pilotos permanece uma etapa administrativa explícita.
- Endpoints de registros devem usar `request.lawSession` e `app.tenantScopedRepository`. O repositório exige organização e unidade da sessão em leituras, atualizações e inserções. A API não aceita escopo de unidade enviado pelo navegador.
- Pelo proxy local, navegador e API usam a mesma origem (`/api/`), então CORS fica desativado no Compose. Em execução direta dos processos, a API aceita somente a origem configurada em `CORS_ORIGIN`. Não exponha as portas em interfaces de rede públicas.

## Publicação

A publicação fica bloqueada até que o ambiente próprio do piloto seja provisionado e os gates abaixo estejam documentados e revisados:

1. REI-503 entregou os apps `apps/law-web` e `apps/law-api` em `develop` (PR #59).
2. REI-510 instala CI isolado por paths sem alterar workflows Cloud/Styles.
3. Definição explícita de provedor, nomes de host e registros DNS dedicados ao piloto, sem reutilizar hostnames ou credenciais do Laravel/Cloud.
4. Segredos em cofre do ambiente de destino, com menor privilégio e rotação; nenhum segredo em artefato, log ou repositório.
5. API não publicada diretamente à Internet sem autenticação e autorização server-side; health check deve revelar somente estado operacional mínimo.
6. Deploy exige aprovação do ambiente e verificação de artefato/commit. Nenhuma ação neste diretório autoriza publicação em produção, corte do legado ou uso de dados reais.

O ADR-0002 escolhe `develop` para integração e `main` para produção, com PR e verificações obrigatórias. Ele não escolhe hospedagem nem domínio e não comprova que environments, DNS, proteção de branches ou pipeline estejam configurados. Não preencher esses valores por inferência. O Compose implementa somente desenvolvimento local; não é configuração de produção.

O contrato e os limites desta primeira etapa de multi-tenancy estão em [`docs/architecture/rei-506-tenant-scope.md`](../../docs/architecture/rei-506-tenant-scope.md). As migrações locais não carregam dados de pessoas, processos ou vínculos reais.
