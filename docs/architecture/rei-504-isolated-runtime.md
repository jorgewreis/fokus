# REI-504 — Isolamento de execução do piloto

## Objetivo

Executar o piloto FOKUS-VARA Next.js/Fastify com configuração, rede e publicação independentes de `apps/law/` (Laravel histórico), `apps/cloud/` e da operação institucional. A decisão aprovada está em [ADR-0002](../adr/0002-fokus-vara-pilot-parallel-architecture.md).

## Contrato local inicial

| Serviço | Endereço local | Porta | Exposição |
| --- | --- | ---: | --- |
| Proxy Nginx | `127.0.0.1` | 3400 | única porta do Compose publicada no host |
| `apps/law-web` | `law-web` na rede interna | 3400 | privado; acessado pelo proxy |
| `apps/law-api` | `law-api` na rede interna | 3401 | privado; acessado em `/api/` pelo proxy |

O arquivo `infra/law/compose.yaml` sobe Next.js e Fastify em uma rede Docker interna. O serviço de ingresso encaminha para esses nomes DNS privados e publica apenas a porta da interface em loopback. A rede de ingresso desativa masquerade de saída. A instalação de dependências ocorre na máquina de desenvolvimento; `node_modules` é montado como somente leitura. Os mounts omitem integralmente `apps/law`, `apps/cloud` e `packages/styles`.

Os exemplos de variáveis vivem nos respectivos apps e em `infra/law/.env.example`. São configurações locais sem credenciais e destinadas somente a dados sintéticos. A conexão com MySQL, tenancy e contratos de sessão ficam nas issues próprias; este contrato não concede acesso a banco real nem a dados institucionais.

## Limites de publicação

- Nenhum hostname, domínio, provedor, credencial ou endereço de produção foi aprovado no ADR. Permanecem em aberto até decisão explícita e provisionamento isolado. Atualização de 13/12/2026: o Jorge definiu o endereço de produção `law.fokuscloud.com.br` e decidiu não ter staging (o DEV é o ensaio); a esteira está em `.github/workflows/law-prod-deploy.yml` e o provisionamento continua pendente (`docs/security/checklist-entrada-producao-law.md`).
- O deploy deve ser acionado por pipeline próprio do piloto, protegido por aprovação e restrito aos caminhos da nova aplicação. Workflows Cloud e Styles não devem ser alterados por este escopo.
- O endpoint da API não deve ficar publicamente acessível sem autenticação e autorização server-side verificadas. No Compose local, não há porta de host para API.
- Não reutilizar secrets, redes, DNS, bancos ou destinos de deploy do legado.
- Não publicar, migrar dados ou alterar produção como consequência desta configuração inicial.

## Dependências e sequência

A REI-503 foi integrada em `develop` pela PR #59. A configuração Compose local agora usa os manifests e entrypoints dos apps. A REI-510 continua responsável pelo lockfile e CI. Esta configuração não publica imagens nem cria workflow de deploy; esses gates devem ser implementados com a REI-510 depois da definição explícita de provedor e domínio.
