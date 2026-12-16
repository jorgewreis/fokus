# Checklist de entrada em produção do Fokus Law (REI-694)

- Referência: [REI-694](https://linear.app/reis-developer/issue/REI-694), plano de desenvolvimento do piloto (12/12/2026, Etapa 1), [ADR-0002](../adr/0002-fokus-vara-pilot-parallel-architecture.md), [vara-modulo-embutido.md](../architecture/vara-modulo-embutido.md).
- Regra: nenhum dado real entra no módulo antes de todos os itens estarem "Feito" e o Jorge assinar ao final. "Em código" quer dizer que o repositório já tem a peça, mas falta executar ou comprovar no servidor.
- Estado em 15/12/2026, após as correções da auditoria de 15/12 (REI-818). Atualizar a coluna de estado a cada item fechado, com data e evidência. A auditoria usou API e dados sintéticos: a integração com MySQL e o ensaio de restauração seguem pendentes de execução autorizada.
- Endereços (decisões do Jorge, 13/12/2026): produção em `https://law.fokuscloud.com.br`; não há staging, o DEV (`law.ios1vcrime.com.br`, dados de teste) é o ensaio, com o mesmo SHA que irá a produção. O site do cartório (shell da Vara) passa a ser servido pelo Law no mesmo endereço, e `ios1vcrime.com.br` redireciona para `law.fokuscloud.com.br`: módulo e shell no mesmo site, cookies `SameSite=Strict` preservados. Nada vai a produção sem o ok explícito do Jorge, dado como revisor do environment `law-prod`.

## Segurança

| Item | Evidência esperada | Estado |
|---|---|---|
| Credenciais da REI-327 revogadas | Confirmação do Jorge, data | Feito, por declaração do Jorge em 15/12/2026: senha do banco, `JWT_SECRET` e SMTP do site legado trocados; Mailgun, GitLab e Builder.io não fazem parte do sistema e a chave SSH de deploy já havia sido trocada (comentários de 01/12/2026 na REI-327) |
| `LAW_CSRF_SECRET`, `LAW_CPF_IDENTITY_SECRET` próprios de produção, nunca copiados do DEV | `shared/api.env` de produção gerado por `prepare-server.sh` | Pendente (script pronto) |
| Contas MySQL de produção (`fokus_app`, `fokus_migr`, `fokus_backup`) sem host curinga (`%`) | `SELECT user, host FROM mysql.user` | Feito no DEV em 16/12/2026 (saída do Jorge no servidor `srv1053508`): `fokus_app` só em `localhost` e `127.0.0.1`, com SELECT, INSERT, UPDATE e DELETE apenas em `fokus_dev`; `root` só em `127.0.0.1`. As contas com host `%` (`admin`, `admin-jorge`, `admin-reis`, `fokuslaw`, `pc-house`) pertencem a outros bancos do servidor (`common`, `fokuscloud`, `fokuscloud-dev`, `fokuslaw`), não ao do Law, e não foram alteradas. O MySQL passou a escutar só em `127.0.0.1` (`bind-address` e `mysqlx-bind-address` em `/etc/mysql/mysql.conf.d/zz-fokus-bind.cnf`; conferido com `ss`, `SHOW VARIABLES` e `/health/ready` 200); o firewall `ufw` está inativo, então o `bind` é a barreira. O `srv1053508` não é só DEV: ele também roda a produção do site antigo (`ios1vcrime.com.br`), e o `bind` derrubou o login dele em 16/12/2026 (ver "Incidente de 16/12/2026" abaixo). Repetir no servidor de produção, conferindo antes o `DB_HOST` de todos os sites do servidor. Decisão de 16/12/2026: a aplicação usa uma única conta (`fokus_app`), só com SELECT, INSERT, UPDATE e DELETE no banco do Law, host `localhost`/`127.0.0.1`; `root` sem acesso remoto. As contas de migração (`fokus_migr`) e de backup (`fokus_backup`) continuam separadas, porque exigem DDL e leitura de gatilhos. O Jorge confere e corrige no próprio servidor (o IP dele não entra na regra) e declara "feito" |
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
| Dados do TJBA não saem do VPS (observabilidade, backup). Decisão de 15/12/2026: logs ficam só no VPS, com rotação, e o backup sai apenas cifrado | Backup off-site cifrado com chave fora do servidor; nenhum SDK externo ligado | Em código (backup); observabilidade: decisão pendente |
| Logs sem cookies, CSRF, CPF, identificadores processuais ou conteúdo de processo | `lawLoggerOptions` (serializador de erro sem mensagem nem stack) e log de requisição só com método, rota, status e tempo (REI-821, commit `90986bd9`); amostra do log de produção | Em código e no Law DEV (15/12/2026); amostra de produção pendente |

## Operação

| Item | Evidência esperada | Estado |
|---|---|---|
| Esteira de produção manual com revisor obrigatório | Environment `law-prod` com required reviewers; run aprovado; proteção da branch `main` e revisão independente da publicação | Feito em 15/12/2026, por captura de tela do Jorge: environment `law-prod` com revisor `jorgewreis` e deploy só a partir de `main` e `law-v*`; ruleset `proteger-main` ativo na `main`, sem lista de bypass, com exclusão e force push bloqueados, PR obrigatório e check `all-checks` obrigatório. Bypass de administradores desmarcado e salvo, por declaração do Jorge em 15/12/2026 (captura e confirmação). Feito |
| Reversão ensaiada | Run com `rollback_to` no DEV voltando à release anterior, com `/health/ready` verde | Pendente (workflow pronto; REI-823) |
| Migrações: lista antes de aplicar; checksum e trava; prévia sem DDL e reversão ensaiada (REI-823) | Log do deploy mostrando "Migrações pendentes" e `Applied`; run de #550 no DEV com migrações desativadas | Em código (#550, `23a4bd58`); publicado no Law DEV em 15/12/2026 |
| Backup agendado com retenção (local 14 dias, off-site 90) | `systemctl list-timers fokus-law-backup.timer`; objetos no bucket | Ensaiado no DEV em 15/12/2026: timer `fokus-law-backup.timer` ligado (02:30 de Salvador), dump local e cópia cifrada (`age` pós-quântico) para o Google Drive do Jorge via `rclone` com escopo `drive.file`, três arquivos conferidos ("0 differences found"), chave privada só com o Jorge. Decisão de 15/12/2026: off-site no Google Drive do Jorge, chave de cifra só com ele. Pendente: repetir no servidor de produção, com o banco e o prefixo `prod` do Drive |
| Ensaio de restauração no próprio servidor, local e a partir do off-site | Saída de `restore-dev-database.sh` com contagens iguais | Feito no DEV em 15/12/2026, local e a partir do Drive: 104 tabelas e 2 gatilhos restaurados, iguais à origem, com checksum conferido; a chave privada foi levada ao servidor só para o ensaio e apagada com `shred`. Pendente: repetir em produção antes de dados reais |
| Exceções do Fastify visíveis no log de erro do PM2 | `pm2 logs --err fokus-law-api` após erro forçado | Em código |
| Rotação de logs | `pm2 conf pm2-logrotate`; `logrotate` do Nginx do vhost | Em código para o PM2. Decisão de 16/12/2026: logs do Nginx e da API só no VPS, rotação diária, 14 dias, comprimidos. Aplicado no DEV em 16/12/2026 (saída do Jorge): `/etc/logrotate.d/law-fokus` com `rotate 14`, `compress` e `delaycompress`; `/etc/logrotate.d/law-fokus-api` (`su root root`, diário, 14, `copytruncate`) cobre `/home/law-fokus/.pm2/logs/*.log`, que antes não girava; simulação com `logrotate -d` sem erro. A compressão só aparece a partir da segunda rotação (`delaycompress`): confirmar um `.gz` nas duas pastas depois de 17/12/2026. Repetir no servidor de produção; o CloudPanel pode recriar o arquivo do Nginx ao refazer o site |
| Alerta de queda e de rotinas (escalonamento, consultas, backup) | Monitor em `/health/ready`; monitor "push" do backup recebendo o toque diário | Feito no DEV em 15/12/2026, com o Better Stack (plano gratuito): heartbeat do backup (esperado a cada 1 dia, tolerância de 3 h), que recebe o toque ao fim de `offsite-backup.sh`; e heartbeat de API e banco (a cada 5 min, tolerância de 5 min), alimentado por `cron` no servidor que só dá o toque se `127.0.0.1:3401/health/ready` responder 200, sem expor nada ao Cloudflare. Alertas por e-mail para a caixa pessoal do Jorge, teste de envio confirmado por ele. Alerta de falha das rotinas de escalonamento e de consulta: risco aceito pelo Jorge em 15/12/2026 para o piloto (a saúde não as cobre; sem heartbeat próprio por rotina). Pendente: repetir tudo em produção com heartbeats novos |
| Erros com rastro (Sentry/GlitchTip self-host) e métricas (OTel) | Alerta chegando num erro forçado no DEV | Pendente: decisão de hospedagem (o VPS de 1 vCPU pode não comportar) |
| Ensaio no DEV (dados sintéticos) com o mesmo commit que vai a produção | Run de `law-dev-deploy.yml` com o SHA promovido, antes do run de `law-prod-deploy.yml`; o workflow de produção confere o artefato `law-dev-rehearsal-<sha>` e o CI aplicável (REI-819) | Em código (#550). Pendente o ensaio do SHA que for promovido (não há staging, decisão de 13/12/2026) |

## Homologação

| Item | Evidência esperada | Estado |
|---|---|---|
| Safari, Edge e celular dentro do iframe (REI-691) | Evidência por combinação (data, commit, resultado) | Aceita como está pelo Jorge em 16/12/2026: Chrome e Edge no computador, Chrome no Android e Safari no iPhone passaram por declaração dele em 15/12/2026 (`docs/quality/evidencias/2026-12-15-rei-691-aparelhos.md`); sem capturas nem versões, e sem registro por passo de zoom, teclado e leitor de tela |
| Roteiros dos módulos no DEV, com dados sintéticos (Etapa 2 do plano) | Evidência em `docs/quality/` | Pendente |
| ADR-0002 e `vara-modulo-embutido.md` com a decisão do iframe | Atualizados em 12/12/2026 | Feito |

## Incidente de 16/12/2026: site antigo sem banco depois do `bind`

- **O que se viu:** das cerca de 11:15 às 11:30 UTC (08:15 às 08:30 na Bahia), o login do `ios1vcrime.com.br` mostrou "Sistema indisponível". O `login-form.php` do site antigo desliga o formulário quando a conexão ao banco falha.
- **Causa:** o site antigo roda no mesmo `srv1053508` e se conectava ao MySQL pelo IP público da própria máquina (`DB_HOST=72.60.250.46` no `.env`, que fica na raiz do site, um nível acima da pasta `public` que o nginx serve). Com o MySQL escutando só em `127.0.0.1`, essa conexão passou a ser recusada.
- **Correção:** o Jorge trocou o `DB_HOST` do site antigo para `127.0.0.1` e apagou depois a cópia do `.env`. Conferido às 11:30 UTC: o formulário voltou a mostrar "Sistema online", e as portas 3306 e 33060 continuam fechadas para fora. O `bind` não foi desfeito.
- **Regra para os próximos passos:** antes de mudar rede, firewall ou contas do MySQL num servidor, listar os sites que ele serve (os `root` do nginx) e o `DB_HOST` de cada um. O `config.php` do site antigo lê o ambiente do PHP antes do `.env`, então conferir também os pools do PHP-FPM.

## Pendências que dependem do Jorge (16/12/2026)

Não são código e não podem ser fechadas pelo repositório. Backup agendado, cópia cifrada no Google Drive, ensaio de restauração (local e a partir do Drive), monitor do backup e da API e proteção da `main` e do `law-prod` já estão feitos no DEV, nas linhas das tabelas acima. Contas MySQL, `bind` e rotação de logs do DEV conferidos em 16/12/2026. Falta executar: confirmar o primeiro `.gz` dos logs; repetir backup, restauração e monitor no servidor de produção, com banco, pasta e heartbeats próprios, antes de dados reais; e assinar este checklist. Riscos aceitos pelo Jorge: manter a chave secreta atual do client OAuth do Google usado pelo `rclone` (ela passou pelo chat do projeto em 15/12/2026), com escopo `drive.file` e cópias cifradas, a rever ao entrar em produção; e rotinas de escalonamento e de consulta sem alerta próprio no piloto. A autorização institucional existe e não é anexada; o registro do seu alcance fica com o Jorge, fora do repositório e do Linear. Para a entrada de dados reais, confirmar também, por release, OIDC/MFA e revogação, contas MySQL e vhost, CSP e isolamento, destino de logs, trilha e restauração.

## Assinatura

Entrada em produção autorizada por: ______________________ (Jorge) em ___/___/______, release `________________________________________`.
