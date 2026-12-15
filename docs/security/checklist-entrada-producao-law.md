# Checklist de entrada em produção do Fokus Law (REI-694)

- Referência: [REI-694](https://linear.app/reis-developer/issue/REI-694), plano de desenvolvimento do piloto (12/12/2026, Etapa 1), [ADR-0002](../adr/0002-fokus-vara-pilot-parallel-architecture.md), [vara-modulo-embutido.md](../architecture/vara-modulo-embutido.md).
- Regra: nenhum dado real entra no módulo antes de todos os itens estarem "Feito" e o Jorge assinar ao final. "Em código" quer dizer que o repositório já tem a peça, mas falta executar ou comprovar no servidor.
- Estado em 15/12/2026, após as correções da auditoria de 15/12 (REI-818). Atualizar a coluna de estado a cada item fechado, com data e evidência. A auditoria usou API e dados sintéticos: a integração com MySQL e o ensaio de restauração seguem pendentes de execução autorizada.
- Endereços (decisões do Jorge, 13/12/2026): produção em `https://law.fokuscloud.com.br`; não há staging, o DEV (`law.ios1vcrime.com.br`, dados de teste) é o ensaio, com o mesmo SHA que irá a produção. O site do cartório (shell da Vara) passa a ser servido pelo Law no mesmo endereço, e `ios1vcrime.com.br` redireciona para `law.fokuscloud.com.br`: módulo e shell no mesmo site, cookies `SameSite=Strict` preservados. Nada vai a produção sem o ok explícito do Jorge, dado como revisor do environment `law-prod`.

## Segurança

| Item | Evidência esperada | Estado |
|---|---|---|
| Credenciais da REI-327 revogadas | Confirmação do Jorge, data | Pendente |
| `LAW_CSRF_SECRET`, `LAW_CPF_IDENTITY_SECRET` próprios de produção, nunca copiados do DEV | `shared/api.env` de produção gerado por `prepare-server.sh` | Pendente (script pronto) |
| Contas MySQL de produção (`fokus_app`, `fokus_migr`, `fokus_backup`) sem host curinga (`%`) | `SELECT user, host FROM mysql.user` | Pendente |
| Sessão expira (12 h / 60 min) e limpeza roda | Teste de integração e log `expired sessions removed` em produção | Em código (REI-778) |
| Limite global de requisições e limite de login por conta | 429 em teste de carga leve; `LAW_RATE_LIMIT_PER_MINUTE` definido | Em código (REI-688) |
| HSTS no vhost, na API e no Next | Passo "Conferir publicação" sem aviso | Em código; vhost pendente |
| Iframe do site antigo com `sandbox`; `frame-ancestors` só com a origem de produção (`LAW_FRAME_ANCESTORS=https://law.fokuscloud.com.br`, `LAW_LEGACY_SITE_ORIGIN=off`) | Cabeçalhos em `law.fokuscloud.com.br` | Em código; variáveis do environment `law-prod` pendentes |
| Regra do Cloudflare para `law.fokuscloud.com.br` (REI-690), revista para o shell da Vara servido na mesma origem | Captura da regra na zona `fokuscloud.com.br` | Pendente |
| Redirecionamento 301 de `ios1vcrime.com.br` (apex e `www`) para `https://law.fokuscloud.com.br` na zona `ios1vcrime.com.br` do Cloudflare, mantendo os endereços do DEV (`dev.` e `law.ios1vcrime.com.br`) | Captura da regra e `curl -I` dos dois endereços | Pendente (decisão de 13/12/2026) |
| Cliente OIDC de produção com MFA obrigatório e claim de CPF (REI-689), redirect `https://law.fokuscloud.com.br/auth/callback` | Login real de um servidor no ensaio em DEV com o emissor de produção | Pendente |
| Desenho do iframe para o endereço de produção: módulo e shell da Vara no mesmo site, com o site do cartório servido pelo Law em `law.fokuscloud.com.br` e `ios1vcrime.com.br` redirecionando para lá | Decisão registrada em `vara-modulo-embutido.md` (13/12/2026); teste do login dentro do iframe em Safari, Edge e celular (REI-691) | Decidido em 13/12/2026; teste pendente |

## Privacidade

| Item | Evidência esperada | Estado |
|---|---|---|
| Revisão dos dados do processo: sigilo, graus 2 a 5, auditoria de leitura | Ata da revisão com o Jorge | Pendente (ata). Em código: visibilidade nos vínculos e agregados de Contatos (REI-820) e desvinculação de pessoa auditada na mesma transação (REI-822), ambos no commit `90986bd9`, no Law DEV |
| Dados do TJBA não saem do VPS (observabilidade, backup) | Backup off-site cifrado com chave fora do servidor; nenhum SDK externo ligado | Em código (backup); observabilidade: decisão pendente |
| Logs sem cookies, CSRF, CPF, identificadores processuais ou conteúdo de processo | `lawLoggerOptions` (serializador de erro sem mensagem nem stack) e log de requisição só com método, rota, status e tempo (REI-821, commit `90986bd9`); amostra do log de produção | Em código e no Law DEV (15/12/2026); amostra de produção pendente |

## Operação

| Item | Evidência esperada | Estado |
|---|---|---|
| Esteira de produção manual com revisor obrigatório | Environment `law-prod` com required reviewers; run aprovado; proteção da branch `main` e revisão independente da publicação | Em código; restrição do environment e proteção da `main` pendentes (do Jorge) |
| Reversão ensaiada | Run com `rollback_to` no DEV voltando à release anterior, com `/health/ready` verde | Pendente (workflow pronto; REI-823) |
| Migrações: lista antes de aplicar; checksum e trava; prévia sem DDL e reversão ensaiada (REI-823) | Log do deploy mostrando "Migrações pendentes" e `Applied`; run de #550 no DEV com migrações desativadas | Em código (#550, `23a4bd58`); publicado no Law DEV em 15/12/2026 |
| Backup agendado com retenção (local 14 dias, off-site 90) | `systemctl list-timers fokus-law-backup.timer`; objetos no bucket | Em código; servidor pendente |
| Ensaio de restauração no próprio servidor, local e a partir do off-site | Saída de `restore-dev-database.sh` com contagens iguais | Pendente |
| Exceções do Fastify visíveis no log de erro do PM2 | `pm2 logs --err fokus-law-api` após erro forçado | Em código |
| Rotação de logs | `pm2 conf pm2-logrotate` | Em código |
| Alerta de queda e de rotinas (escalonamento, consultas, backup) | Monitor em `/health/ready`; monitor "push" do backup recebendo o toque diário | Pendente: decidir hospedagem (Uptime Kuma no VPS ou serviço externo sem dados sensíveis) |
| Erros com rastro (Sentry/GlitchTip self-host) e métricas (OTel) | Alerta chegando num erro forçado no DEV | Pendente: decisão de hospedagem (o VPS de 1 vCPU pode não comportar) |
| Ensaio no DEV (dados sintéticos) com o mesmo commit que vai a produção | Run de `law-dev-deploy.yml` com o SHA promovido, antes do run de `law-prod-deploy.yml`; o workflow de produção confere o artefato `law-dev-rehearsal-<sha>` e o CI aplicável (REI-819) | Em código (#550). Pendente o ensaio do SHA que for promovido (não há staging, decisão de 13/12/2026) |

## Homologação

| Item | Evidência esperada | Estado |
|---|---|---|
| Safari, Edge e celular dentro do iframe (REI-691) | Evidência por combinação (data, commit, resultado) | Pendente |
| Roteiros dos módulos no DEV, com dados sintéticos (Etapa 2 do plano) | Evidência em `docs/quality/` | Pendente |
| ADR-0002 e `vara-modulo-embutido.md` com a decisão do iframe | Atualizados em 12/12/2026 | Feito |

## Pendências que dependem do Jorge (15/12/2026)

Não são código e não podem ser fechadas pelo repositório: confirmar a revogação das credenciais da REI-327; ensaiar a restauração no próprio servidor; agendar o backup com retenção; configurar o alerta de queda e de falha das rotinas; revisar as contas MySQL com host curinga e aplicar e verificar a configuração de logs no vhost efetivo do CloudPanel; conferir o destino dos logs; registrar de forma reservada o alcance da autorização institucional (que fica fora do Linear e do repositório); validar a homologação cross-browser (REI-691); e assinar este checklist. Para a entrada de dados reais, confirmar também, por release, OIDC/MFA e revogação, contas MySQL e vhost, CSP e isolamento, destino de logs, trilha e restauração.

## Assinatura

Entrada em produção autorizada por: ______________________ (Jorge) em ___/___/______, release `________________________________________`.
