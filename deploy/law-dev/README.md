# Implantação DEV do módulo Expedições no VPS da Vara

Decisão e desenho de identidade: `docs/architecture/vara-modulo-embutido.md`. Este guia cobre somente o DEV. Produção usa workflow próprio com gate automático de CI e do mesmo SHA ensaiado no DEV; os pré-requisitos de infraestrutura e REI-694 permanecem obrigatórios.

Desde 05/12/2026 o módulo é exibido num iframe do shell da Vara e publicado em `law.ios1vcrime.com.br` (cookies de primeira parte). O emissor OIDC do DEV é `dev.fokuscloud.com.br`, instalado com `deploy/cloud-dev/install-cloud-dev.sh`. Os passos 1 e 2 abaixo descrevem a primeira publicação em `law.fokuscloud.com.br`; os demais já usam os endereços atuais.

**Endereços (decisões do Jorge, 13/12/2026).** Produção: `https://law.fokuscloud.com.br`. Não há staging: o DEV é o ensaio do que vai a produção (mesmo SHA, checklist da REI-694). Em produção o site do cartório (o shell da Vara) passa a ser servido pelo Law, no mesmo endereço, e `ios1vcrime.com.br` redireciona para `law.fokuscloud.com.br`; módulo e shell ficam no mesmo site, o que preserva os cookies `SameSite=Strict` do desenho em `docs/architecture/vara-modulo-embutido.md`. O DEV muda para `law-dev.fokuscloud.com.br` junto com essa etapa, conforme o mapa de endereços de todos os produtos em `docs/adr/0005-mapa-de-enderecos-dos-produtos.md`; até lá, continua em `law.ios1vcrime.com.br` e `dev.ios1vcrime.com.br`. O deploy segue os gates automáticos definidos em REI-884; produção depende dos pré-requisitos REI-689/690/694.

## 1. Cloudflare (zona fokuscloud.com.br)

1. A regra antiga de redirecionamento de `law.fokuscloud.com.br` para o site do produto foi removida em 04/12/2026. As regras "Apex para www" e "Fokus Lead" permanecem.
2. O DNS `law` já aponta para o VPS (72.60.250.46, com proxy). Mantenha assim.
3. A regra de firewall personalizada "Fokus Vara - bloquear abertura direta de law" fica ativa. Ela recusa com 403 a abertura direta na barra do navegador e permite as chamadas do módulo e as navegações vindas do site da Vara ou do Cloud. Não a altere sem conferir os casos com o rastreador de requisições: digitar o endereço, link vindo de `dev.ios1vcrime.com.br`, chamada `fetch` do módulo e requisição sem cabeçalhos. **Em produção ela será desligada na etapa 7**, com o Law publicado e antes do primeiro acesso (decisão do Jorge de 25/12/2026, REI-690): o Cloud e a página "Entrando…" não informam a origem da navegação (`Referrer-Policy`), e a regra recusaria a volta do login. O controle de acesso é o login do Cloud com segunda verificação.

## 2. CloudPanel e nginx

1. No site fokus já existente no CloudPanel, adicione o domínio `law.fokuscloud.com.br` e emita o certificado (o SSL do Cloudflare está em `full`).
2. No vhost desse domínio, acrescente o encaminhamento abaixo. As portas 3400 e 3401 não podem estar em uso por outro serviço.

   ```nginx
   location /api/ {
     proxy_pass http://127.0.0.1:3401/;
     proxy_set_header Host $host;
     proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
     proxy_set_header X-Forwarded-Proto $scheme;
     client_max_body_size 1m;
   }
   location / {
     proxy_pass http://127.0.0.1:3400;
     proxy_set_header Host $host;
     proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
     proxy_set_header X-Forwarded-Proto $scheme;
   }
   ```

3. Instale o PM2 para o usuário do site (`npm install -g pm2`) e registre a inicialização automática (`pm2 startup`).

### Logs do vhost do Law

Use o formato `law_private` e o `map` de [`infra/law/nginx.conf`](../../infra/law/nginx.conf) no contexto `http` do Nginx. Aplique esse formato apenas ao `access_log` do vhost Law, preservando o caminho e a rotação dos arquivos de cada ambiente. O formato registra método, serviço, status, duração e identificadores gerados. `upstreamRequestId` permite localizar a mesma requisição no log da API.

Configure `error_log /dev/null;` no bloco `server` do Law. O log de erro HTTP nativo do Nginx pode incluir a URL completa. Consulte os status 4xx e 5xx pelo log de acesso sanitizado, erros da aplicação no PM2 e erros de inicialização do Nginx no log global. Confira o vhost de 80 e 443 e a configuração herdada de locais e includes para evitar um segundo log de acesso com a URL.

Em DEV, verifique a sintaxe e confira uma requisição sintética com marcadores de caminho, query, cabeçalho e corpo. O registro deve conter apenas os campos do formato, com o `upstreamRequestId` igual ao `x-request-id` da resposta da API. A configuração do CloudPanel é aplicada separadamente ao deploy do código.

## 3. Cliente OIDC no Fokus Cloud

O administrador do Fokus Cloud cadastra um cliente OIDC para o módulo, com redirect URI `https://law.ios1vcrime.com.br/auth/callback`, escopo `openid`, PKCE obrigatório e MFA exigido. O token deve trazer `email_verified=true`, `acr` e `amr` com MFA, além da claim de CPF, conforme o REI-505 e o REI-535. Guarde o `client_id` e o emissor para os arquivos de ambiente.

## 4. Banco de dados

Crie o banco `fokus_dev` com duas contas. `fokus_migr` tem privilégios completos no banco e roda só as migrações. `fokus_app` tem apenas `SELECT, INSERT, UPDATE, DELETE`, sem DROP, ALTER ou TRIGGER (REI-534). Nenhuma das duas tem acesso ao banco do site da Vara. Se o binlog estiver ativo, a migração 022 exige `log_bin_trust_function_creators=1` ou conta privilegiada.

## 5. Diretório e segredos

Crie em `LAW_DEV_PATH` as pastas `releases/` e `shared/` (modo 700). Os arquivos de `shared/` ficam com modo 600, e os segredos são gerados com `openssl rand -base64 48`.

`shared/api.env`:

```dotenv
LAW_DATABASE_HOST=127.0.0.1
LAW_DATABASE_PORT=3306
LAW_DATABASE_NAME=fokus_dev
LAW_DATABASE_USER=fokus_app
LAW_DATABASE_PASSWORD=...
LAW_CPF_IDENTITY_SECRET=...        # estável; trocar invalida os vínculos por CPF
LAW_CSRF_SECRET=...                # obrigatório: a API não sobe em produção sem ele (tokens CSRF sobrevivem a reinícios)
CORS_ORIGIN=https://law.ios1vcrime.com.br
CLOUD_OIDC_ISSUER=https://dev.fokuscloud.com.br
CLOUD_OIDC_AUDIENCE=...            # audiência definida pelo Cloud para o módulo
LAW_TRUST_PROXY=loopback           # o nginx está na mesma máquina; sem isso todos dividem o limite de login
# LAW_SESSION_MAX_AGE_MS=43200000  # sessão comum: 12 h no total (padrão)
# LAW_SESSION_IDLE_MS=3600000      # e 60 min sem uso (padrão); vencidas saem do banco a cada 15 min
# Avisos por e-mail (REI-692). Sem estas linhas nada é enviado. Veja a seção "Avisos por e-mail" abaixo.
# LAW_MESSAGING_MODE=live
# LAW_MESSAGING_COURT_AUTHORIZATION=confirmed
# SMTP_HOST=...
# SMTP_PORT=465
# SMTP_USER=suporte@fokuscloud.com.br
# SMTP_PASSWORD=...                # só aqui, modo 600; nunca no repositório nem em chat
# SMTP_FROM=Fokus Law <suporte@fokuscloud.com.br>
```

### Avisos por e-mail (SMTP)

Na produção, como root, `bash deploy/law-dev/email-producao.sh conferir` e depois `ligar`. O comando lê a conta de e-mail que o Fokus Cloud de produção já usa (Jorge, 30/12/2026), entra nela para testar, sem mandar mensagem, grava as linhas abaixo no `shared/api.env` do Law, reinicia só a API e espera ela atender; se não atender, a configuração anterior volta sozinha. Nenhuma senha é digitada nem mostrada. A linha `LAW_MESSAGING_COURT_AUTHORIZATION` é uma declaração de quem roda o comando: ele pede a palavra "autorizado" e não a grava sem ela. `desligar` volta o envio para `off` e apaga a cópia da senha. Se a senha da conta mudar no Cloud, rode `ligar` de novo.

Antes de ligar, o workflow `law-email-test.yml`, acionado pela `main` no GitHub, inclusive pelo celular, manda uma mensagem de teste por essa mesma conta ao superadministrador da plataforma.

Sem terminal (Jorge, 31/12/2026): o workflow `law-email-envio.yml`, acionado pela `main` no GitHub, inclusive pelo celular, liga e desliga o envio com o mesmo arquivo. Para ligar, quem aciona digita "autorizado" no campo, e isso é a mesma declaração: assistente, rotina ou outro workflow não deve preenchê-lo. No Run workflow, troque a ramificação de `develop`, que vem marcada, para `main`; fora dela, o GitHub recusa. Só o dono do repositório consegue acionar. O Law cria uma chave descartável, o Cloud deixa a conta cifrada com ela em uma pasta de `/tmp` do servidor (`email-conta-cloud.php`) e só o Law a abre; a senha nunca passa aberta pelo GitHub, e a chave e a pasta são apagadas no fim.

No DEV, os passos são à mão. Remetente: `suporte@fokuscloud.com.br`. Use o mesmo servidor, a mesma porta e a mesma conta que o Cloud usa para enviar e-mail (os valores estão no ambiente do Cloud). Passos no DEV, como o usuário do site:

1. Acrescente ao `shared/api.env` as linhas `LAW_MESSAGING_MODE`, `LAW_MESSAGING_COURT_AUTHORIZATION`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` e `SMTP_FROM` (modelo acima) e confira `chmod 600`.
2. Reinicie a API: `pm2 restart fokus-law-api-<sufixo> --update-env` (ou publique de novo).
3. Entre no Law com o usuário de teste e cadastre o e-mail de teste em Sistema, Notificações: o código de confirmação chega a esse endereço, e já comprova o envio.
4. Com um prazo próximo e um escalonamento (prioridade elevada ou etapa acima do tempo) entre os avisos não lidos do usuário, acione `POST /workspaces/:spaceId/notifications/dispatch`. A resposta traz `sent`/`failed`; o e-mail de resumo chega ao destino de teste.
5. Se `failed` for maior que zero, o motivo está em `law_message_deliveries.failure_code` (e na tela de canais): `smtp_auth`, `smtp_connection`, `smtp_timeout`, `smtp_tls` etc. A tabela de códigos está em `apps/law-api/MENSAGERIA.md`. A entrega pode ser repetida até cinco vezes.

`LAW_TRUST_PROXY` é o que faz o limite de tentativas de `/auth/exchange` e `/auth/support-exchange` (30 por minuto por endereço e 10 por conta; `LAW_AUTH_RATE_LIMIT_PER_IP` e `LAW_AUTH_RATE_LIMIT_PER_ACCOUNT` ajustam) contar cada pessoa separadamente. O login passa pelo servidor do Next, que repassa o `X-Forwarded-For` do nginx à API (`app/auth/callback`). Depois de subir, confira que o endereço real chega à API: faça um login e, no log da API, a linha de `POST /auth/exchange` deve trazer o `remoteAddress` do seu computador, não `127.0.0.1`. Se aparecer `127.0.0.1`, todos dividem o mesmo limite e o `LAW_TRUST_PROXY` ou o cabeçalho precisam ser revistos. Valor recusado (`true`, `*`) impede a API de subir. Sem a variável em produção, a API registra um aviso na partida.

`shared/migrate.env`: as mesmas linhas `LAW_DATABASE_*`, com `LAW_DATABASE_USER=fokus_migr`.

`shared/web.env`:

```dotenv
CLOUD_OIDC_ISSUER=https://dev.fokuscloud.com.br
CLOUD_OIDC_CLIENT_ID=fokus-law-web
CLOUD_OIDC_REDIRECT_URI=https://law.ios1vcrime.com.br/auth/callback
LAW_API_INTERNAL_URL=http://127.0.0.1:3401
# O Law é a casca: depois do login a pessoa fica nele. (Valor antigo, do tempo do iframe:
# https://dev.ios1vcrime.com.br/home.php?abrir=fokusexpedicoes; ainda funciona, com um salto a mais.)
LAW_WEB_POST_LOGIN_URL=https://law.ios1vcrime.com.br/
```

Não há segredo compartilhado com o site da Vara.

Dentro do iframe o módulo não redireciona sozinho para o login: o Cloud recusa ser emoldurado e
os navegadores bloqueiam a navegação do topo sem clique. O botão "Entrar" abre o login em página
inteira (`target="_top"`) e, concluído o login, `LAW_WEB_POST_LOGIN_URL` devolve o usuário à Vara.

## 6. Site da Vara (DEV)

No `.env` do DEV da Vara, defina somente:

```dotenv
FOKUS_MODULE_URL=https://law.ios1vcrime.com.br
# Depois do login, a home.php leva o usuário interno direto ao Fokus Law (casca nova, sem clicar em "Expedições").
FOKUS_SHELL_ENTRADA=1
```

Com `FOKUS_SHELL_ENTRADA=1` o Law, aberto em página inteira, redireciona sozinho ao login do Cloud quando não há sessão
(só dentro de iframe ele mostra o botão "Entrar"). `/home.php?legado=1` mantém o menu antigo.

Sem essa variável, o item "Fokus" não aparece no menu, e a página responde 404.

## 7. GitHub (environment `law-dev`)

Secrets: `LAW_DEV_SSH_KEY_B64`, `LAW_DEV_SSH_HOST`, `LAW_DEV_SSH_USER` (usuário do site fokus no CloudPanel), `LAW_DEV_SSH_KNOWN_HOSTS` (linha conferida no console, nunca obtida por `ssh-keyscan` no CI) e `LAW_DEV_PATH`.
Variables: `LAW_DEV_WEB_ORIGIN=https://law.ios1vcrime.com.br` e `LAW_DEV_FRAME_ANCESTORS=https://dev.ios1vcrime.com.br` (origens que podem emoldurar o módulo, lidas no build).

O workflow **Fokus Law — deploy DEV** publica automaticamente o SHA de cada push relevante em `develop`; `workflow_dispatch` permanece disponível para ensaios e reversões. Ele roda typecheck e testes da API, monta o artefato, envia por rsync, aplica as migrações de expansão com `fokus_migr`, troca o link `current`, recarrega o PM2 com `wait_ready` e confere, por SSH no próprio servidor (o Bot Fight Mode da zona desafia o curl do CI), `/api/health`, o `frame-ancestors` e o `noindex`. O resultado bem-sucedido gera o artefato `law-dev-rehearsal-<sha>` usado pelo gate de produção.

A API responde em três endereços de saúde: `/health/live` (o processo está de pé, sem consultar nada), `/health/ready` (também confere o MySQL com `SELECT 1`; devolve 503 sem banco) e `/health`, alias de prontidão mantido por compatibilidade com o deploy e o nginx. Ao receber SIGTERM ou SIGINT a API para os jobs em segundo plano, fecha o servidor e só então solta o banco, com limite de 10 s.

## 8. Cargas iniciais (conta de migração)

As contas de servidores vêm do Fokus Cloud, criadas em lote pela chefia. Para cada uma, o `issuer` é o do Cloud e o `subject` é o identificador dado pelo Cloud, não o `id_usuario` do site:

```sql
INSERT INTO law_organizations (organization_id, display_name) VALUES ('tjba', 'Tribunal de Justiça da Bahia');
INSERT INTO law_units (organization_id, unit_id, display_name) VALUES ('tjba', '1vcrime-ilheus', '1ª Vara Crime de Ilhéus');
INSERT INTO law_module_entitlements (organization_id, module_code, status) VALUES ('tjba', 'fokus_law', 'active');
INSERT INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id)
  VALUES ('<emissor do Cloud>', '<subject do Cloud>', 'tjba', '1vcrime-ilheus');
INSERT INTO law_user_unit_roles (issuer, subject, organization_id, unit_id, role_code)
  VALUES ('<emissor do Cloud>', '<subject do Cloud>', 'tjba', '1vcrime-ilheus', 'lead');
```

O catálogo de trabalho da unidade (espaço, fluxo, colunas e tipos de tarefa) ainda precisa de carga própria antes do uso real do Kanban. O desenho do lote de contas e do vínculo por CPF está na issue de acompanhamento.

No DEV, `deploy/law-dev/provision-member.sh` faz essa carga para uma conta do Cloud DEV (emissor `https://dev.fokuscloud.com.br`, subject igual ao id `USR` do Cloud), de forma idempotente.

O espaço de trabalho "Expedições" é criado por `deploy/law-dev/seed-work-space.sh` (idempotente, depois do `provision-member.sh`). O catálogo em si, com o fluxo "ciclo-operacional" e o tipo "Tarefa", é carregado pela API em `POST /workspaces/expedicoes-1vcrime-ilheus/task-catalog/initialize`, por um administrador ou líder.

Para o primeiro uso real, a carga inicial da Vara (pessoas e perfis, espaço e catálogo, Cartório e Gabinete com responsável e suplente, modelos de tarefa e de expedição, processos em andamento e a fila do DataJud) é feita de uma vez, a partir da planilha, por `apps/law-api/scripts/initial-load.ts` (no bundle, `initial-load.mjs`). Roteiro, ensaio e leitura do relatório: [`carga-inicial.md`](carga-inicial.md) (REI-693). Ela pressupõe a organização e a unidade já criadas.

## 9. Backup e restauração do banco (REI-534)

Conta de backup, criada pelo administrador do MySQL, somente leitura sobre `fokus_dev`:

```sql
CREATE USER 'fokus_backup'@'127.0.0.1' IDENTIFIED BY '...';
GRANT SELECT, SHOW VIEW, LOCK TABLES, TRIGGER, EVENT ON fokus_dev.* TO 'fokus_backup'@'127.0.0.1';
```

Ela não tem INSERT, UPDATE, DELETE, DROP nem ALTER, e não é usada pela aplicação nem pelas migrações. As credenciais ficam em `/root/.fokus-backup.cnf` (dono root, modo 600, formato `[client]`, com `host=127.0.0.1` e `port=3306`). Ficam fora de `shared/`: a conta tem TRIGGER, que permite remover os gatilhos de auditoria da migração 022, então o usuário do site, que executa a aplicação, não pode lê-las.

- `backup-dev-database.sh`, executado como root (por exemplo, por um timer do systemd), gera `/var/backups/fokus-law/fokus_dev-AAAAMMDD-HHMMSS.sql.gz` com o respectivo `.sha256`, dono root e modo 600, fora do alcance do usuário do site, e remove backups com mais de 14 dias (`RETENTION_DAYS`). Usa `--single-transaction`, portanto não bloqueia as tabelas InnoDB.
- `restore-dev-database.sh`, executado como root, valida o checksum e restaura o backup em um banco de ensaio. O destino precisa ser um banco de ensaio (`fokus_<ambiente>_restore_<nome>`). As linhas do dump que escolhem o banco são retiradas e, se sobrar alguma, nada é carregado (até a REI-927, só `fokus_dev` era trocado: o ensaio de outro banco escreveria por cima dele). A contagem de tabelas e gatilhos é comparada com a origem. As credenciais do administrador ficam em arquivo de modo 600 indicado por `ADMIN_CNF`.

Rotinas (procedures e functions) não entram no backup: o MySQL exige o privilégio ALTER ROUTINE para exibir sua definição, e esse privilégio permite também DROP. O projeto usa gatilhos (migração 022), que entram no backup pelo privilégio TRIGGER. Se rotinas forem criadas, esta decisão deve ser revisada.

Ensaio de restauração: `bash restore-dev-database.sh /var/backups/fokus-law/<arquivo>.sql.gz fokus_dev_restore_ensaio`. O ensaio foi executado localmente com MySQL 8.0.46 (a produção usa Percona 8.4): as contagens coincidiram e o gatilho e os bytes binários foram preservados. O ensaio no próprio servidor ainda deve ser feito antes de o banco receber dados reais.

## 10. Verificação somente leitura do servidor (REI-534)

`check-server-node.sh` confere, sem alterar nada, a versão do Node (faixa do piloto), o PM2 e o systemd, as portas, o espaço, as permissões dos `.env` e a separação entre `fokus_dev` e os bancos da Vara. Rode no servidor como root ou como o usuário do site: `bash deploy/law-dev/check-server-node.sh`. Ele não substitui o ensaio de restauração com a conta `fokus_backup`, que ainda é pendente no servidor.

`conferir-copias.sh`, como root, mostra a última cópia de cada banco do servidor, inclusive as do CloudPanel, e diz se está em dia e inteira. Só lê, não usa senha e não mostra conteúdo.

`copiar-agora.sh`, como root, executa na hora o mesmo comando que o CloudPanel agenda para a madrugada, sem apagar as cópias antigas, e chama a conferência acima. Serve para provar que a cópia automática funciona depois de mudar a senha guardada no painel.

## 11. Ambientes: DEV e produção (REI-688)

Os dois ambientes usam o mesmo workflow reutilizável `.github/workflows/law-deploy.yml`. Os pushes relevantes em `develop` publicam o DEV; pushes relevantes em `main` publicam produção somente depois de comprovar o mesmo conteúdo ensaiado no DEV e CI aplicável verde. `workflow_dispatch` continua para publicação/reversão manual. Não há staging (decisão de 13/12/2026). Se a árvore de um merge em `main` divergir da árvore do SHA ensaiado, o gate interrompe a publicação.

| Ambiente | Workflow | Environment | Regras próprias |
|---|---|---|---|
| DEV (`law.ios1vcrime.com.br`) | `law-dev-deploy.yml` | `law-dev` | push relevante em `develop` publica `github.sha`; dispatch continua para ensaio/reversão; migrações aplicadas após listagem; gera evidência de ensaio |
| Produção (`law.fokuscloud.com.br`) | `law-prod-deploy.yml` | `law-prod` | push relevante em `main` resolve o SHA ensaiado no DEV com árvore idêntica à integrada e exige CI verde; migrações são aplicadas após listagem; dispatch requer confirmação digitada para nova publicação; bundle guardado como artefato |

Segredos de cada environment (nomes genéricos; o `law-dev` ainda aceita os antigos `LAW_DEV_*`, com prioridade para os genéricos): `LAW_SSH_KEY_B64`, `LAW_SSH_HOST`, `LAW_SSH_USER`, `LAW_SSH_KNOWN_HOSTS`, `LAW_PATH`. Variáveis: `LAW_WEB_ORIGIN`, `LAW_FRAME_ANCESTORS` (origem do shell da Vara que pode embutir o módulo), `LAW_LEGACY_SITE_ORIGIN` (site antigo embutido no círculo "Antigo"; `off` desliga). Em produção as duas últimas são obrigatórias: o build grava essas origens no bundle, por isso cada ambiente tem o próprio build do mesmo commit. Valores do environment `law-prod`: `LAW_WEB_ORIGIN=https://law.fokuscloud.com.br`, `LAW_FRAME_ANCESTORS=https://law.fokuscloud.com.br` (o shell da Vara é servido pelo próprio Law; a lista gera `frame-ancestors 'self' https://law.fokuscloud.com.br`), `LAW_LEGACY_SITE_ORIGIN=off` (com `ios1vcrime.com.br` redirecionando para o Law, o site antigo não tem mais endereço para ser embutido; só muda se o Jorge der a ele um endereço próprio). No servidor, `prepare-server.sh` recebe `WEB_ORIGIN=https://law.fokuscloud.com.br` e `CLOUD_ISSUER=https://www.fokuscloud.com.br`, que viram `CORS_ORIGIN`, `CLOUD_OIDC_REDIRECT_URI` e `LAW_WEB_POST_LOGIN_URL`; o cliente OIDC de produção (REI-689) precisa do redirect `https://law.fokuscloud.com.br/auth/callback`.

Desenho em produção (decisão de 13/12/2026): `docs/architecture/vara-modulo-embutido.md` condiciona os cookies `SameSite=Strict` do módulo a módulo e shell estarem no mesmo site registrável. A decisão foi levar o site do cartório para o Law, em `law.fokuscloud.com.br`, e redirecionar `ios1vcrime.com.br` (apex e `www`) para lá, com 301 na zona `ios1vcrime.com.br` do Cloudflare. Assim o shell e o módulo ficam na mesma origem e o desenho de cookies vale sem alteração. Pendências desse desenho no checklist da REI-694: a regra de redirecionamento, a regra de firewall de `law.fokuscloud.com.br` (REI-690) revista para o shell na mesma origem, e o teste em Safari, Edge e celular (REI-691).

### Assinaturas no mesmo servidor (REI-927)

Cada assinatura do Fokus Law fica neste VPS, separada das demais e do DEV (decisão do Jorge de 23/12/2026). `LAW_ENV=<sufixo>` (2 a 12 letras minúsculas ou números; `dev` é recusado) escolhe a assinatura em todos os scripts. Sem `LAW_ENV`, eles continuam cuidando só do DEV.

| | DEV (sem `LAW_ENV`) | `LAW_ENV=prod` |
|---|---|---|
| Banco | `fokus_dev` | `fokus_prod` |
| Contas MySQL | `fokus_app`, `fokus_migr`, `fokus_backup` | `fokus_app_prod`, `fokus_migr_prod`, `fokus_backup_prod`, cada uma só no próprio banco |
| Backups | `/var/backups/fokus-law` | `/var/backups/fokus-law-prod` |
| Credencial do backup e cópia externa | `/root/.fokus-backup.cnf`, `/root/.fokus-offsite.env` | `/root/.fokus-backup-prod.cnf`, `/root/.fokus-offsite-prod.env` (com pasta própria no remoto) |
| Wrappers e timer | `fokus-law-backup` etc. | `fokus-law-backup-prod` etc. |
| PM2 e portas | `fokus-law-api`, 3401 e 3400 | `fokus-law-api-prod`, portas próprias |

Ordem, como root, a partir de uma cópia do repositório. **Só com o checklist da REI-694 em dia e fora do expediente: o MySQL e o nginx são os mesmos do site antigo.**

0. No CloudPanel, crie um site Node.js 24 só interno, `law-prod.fokuscloud.com.br`, com a porta 3410 e o usuário `law-fokus-prod`. O usuário nasce com o site. O nome não entra no DNS nem é divulgado: o endereço oficial é `law.fokuscloud.com.br`, cujo site já existe no painel, com o usuário `law-fokus`, do DEV. **Não apague esse site:** os arquivos do DEV ficam na pasta desse usuário.
1. `bash deploy/law-dev/site-producao.sh conferir` só lê e diz se algo impede a criação: usuário, Node, portas, MySQL, banco, memória e disco.
2. `bash deploy/law-dev/site-producao.sh criar` cria o banco, as contas, as pastas e os segredos, e confere no fim que as contas entram no banco e que o DEV continua no ar. Pede um "sim" antes de criar, não mostra senhas e pode ser repetido: se parar no meio, continua com as mesmas senhas. Ele usa `create-dev-database.sh` e `prepare-server.sh` com os valores da produção. Se o MySQL recusar a senha guardada no CloudPanel, a atual é pedida no terminal, sem eco e sem gravação.
3. Antes de publicar (passo 6), aponte o site `law.fokuscloud.com.br` para a produção no CloudPanel: porta do aplicativo 3410 e, no vhost, `/api/` na porta 3411. A conferência final da publicação passa por esse endereço e falharia sem isso. O comando `ligar-producao.sh`, do passo 5, diz antes se o site também atende o DEV; nesse caso, não mude as portas.
4. `bash deploy/law-dev/copias-producao.sh` faz este passo e o seguinte, liga a rotação dos registros e o alerta geral das cópias (seção 14). Pode ser repetido. O que ele usa por dentro: `LAW_ENV=prod DEPLOY_USER=law-fokus-prod bash deploy/law-dev/ops/install-ops.sh` instala wrappers, timer e sudoers. O usuário do site só pode pedir o backup, sem argumentos.
5. `/usr/local/sbin/fokus-law-provision-backup-prod`, `/usr/local/sbin/fokus-law-backup-prod` e, com `/root/.fokus-offsite-prod.env` pronto, `/usr/local/sbin/fokus-law-offsite-backup-prod`.
   Antes de publicar, cadastre o login no Cloud de produção (REI-689): `bash deploy/law-dev/login-producao.sh conferir` e depois `criar`. Ele gera a chave de assinatura, grava só as linhas `FOKUS_OIDC_*` na configuração do Cloud, guarda cópia do que existia e desfaz tudo se o Cloud deixar de responder como antes. **Nunca rode `config:cache` no Cloud de produção:** a versão é selada, e o arquivo de cache quebraria o selo. O emissor é `https://www.fokuscloud.com.br`: o endereço sem `www` redireciona, e o Law recusa redirecionamento. No CloudPanel, o vhost do Cloud precisa entregar `/.well-known/openid-configuration` à aplicação; o modelo padrão responde 404 para tudo em `/.well-known`. Troque `location ~ /.well-known {` por `location ~ /.well-known/acme {`, como foi feito em 25/12/2026: a renovação do certificado segue na regra, e o resto vai para a aplicação.
   `bash deploy/law-dev/publicacao-github.sh` cria a chave de publicação e cadastra os cinco segredos e as três variáveis do environment `law-prod` (decisão do Jorge de 25/12/2026). O login no GitHub é por código, digitado em `github.com/login/device`; esse acesso alcança a conta inteira, fica numa pasta temporária e é revogado no fim, também quando algo falha. Pode ser repetido: cada execução troca a chave. O comando continua se a tela cair; `ver` no fim mostra o último resultado. Não publica nem muda quem aprova a publicação.
   Por último, `bash deploy/law-dev/ligar-producao.sh` confere se o MySQL aceita os gatilhos, grava no Cloud e no Law as duas senhas internas (`LAW_UNIT_PROJECTION_SECRET` e `LAW_SERVICE_SECRET`), com cópia e volta automática, cria o serviço que levanta o PM2 depois de reiniciar o servidor e confere o endereço do passo 3. O serviço executa o PM2 como o usuário do site, nunca como root.
6. Publique pelo workflow. Depois, `/usr/local/sbin/fokus-law-restore-rehearsal-prod` ensaia a restauração em `fokus_prod_restore_ensaio` e apaga essa cópia ao fim, porque ela tem dados reais.
7. `bash deploy/law-dev/unidade-producao.sh` cria a unidade da Vara no Law vazio, com o espaço Expedições, sem pessoas. Depois, no Cloud Admin, na ficha da empresa, "Ligar ao Law" escolhe essa unidade e envia o plano e as pessoas: o administrador da unidade no Cloud vira administrador no Law. `provision-member.sh` e `seed-work-space.sh` fazem o mesmo à mão, pelo servidor, e ficam para o DEV e para emergência.

Uma segunda assinatura também precisa de environment e workflow próprios no GitHub: hoje só existe o `law-prod`.

## 12. Publicar e reverter

Publicação: rode o workflow do ambiente com `ref`. O job confere entradas, roda typecheck e testes da API, monta o bundle, envia para `releases/<sha>` e, no servidor:

1. lista as migrações pendentes (`migrate.mjs --list`) com a conta da aplicação. A prévia funciona em banco vazio, com o registro antigo sem checksum ou com o registro atual. Se houver pendências e `apply_migrations` for `false`, para antes da ativação. Com `true`, usa `fokus_migr` para aplicar sob trava;
2. troca `current` para a release nova;
3. `pm2 startOrReload` com o `ecosystem.config.cjs` da própria release (`wait_ready`: a instância antiga da API só cai quando a nova já atende) e confere no `pm2 jlist` que os processos assumiram a pasta nova; se o PM2 não trocar, cai para `delete` + `start`;
4. espera `/health/ready` da API e `/signed-out` do web; mantém as 5 releases mais recentes.

Promoção: o push relevante em `develop` aciona automaticamente a [publicação DEV](../../.github/workflows/law-dev-deploy.yml) com `github.sha`. Quando a publicação e a conferência do vhost passam, ela guarda a evidência `law-dev-rehearsal-<sha>` no run. O push em `main` é automático quando o SHA ensaiado tem árvore idêntica à versão integrada (inclusive merges de PR) e o gate encontra CI verde em `develop` para cada workflow Law cujos filtros sejam atingidos pelo diff do SHA ensaiado contra seu primeiro pai. O gate falha fechado para ensaio ausente/expirado, CI ausente ou árvores diferentes. O environment `law-prod` não exige revisor desde 26/12/2026: o que entra na `main` segue direto para a publicação. Os pré-requisitos REI-689/690/694 e a proteção da `main` continuam separados da publicação. Nada usa dados reais antes do aceite de segurança/privacidade.

Montagem e publicação são jobs separados: `build` instala dependências, testa e monta o bundle sem nenhum segredo; `publish` recebe o bundle pronto e só então usa as chaves. Em produção a fonte chega empacotada (`git archive` do SHA conferido). O SSH é direto; com a variável `LAW_DEPLOY_VIA_WIREGUARD=true` no environment, ele passa pelo túnel WireGuard (exige `WG_CLIENT_PRIVATE_KEY`). Ligue e teste o túnel antes de fechar a porta 22 pública. Com `apply_migrations=false`, o workflow lista as migrações e para, mesmo sem pendências.

**Levar a `develop` para a `main`:** antes, a `main` precisa estar contida na `develop`; depois, incorpore com **merge commit**. Com squash, o commit da `main` não tem o SHA ensaiado como pai, e o gate recusa a publicação.

Reversão: rode o mesmo workflow com `rollback_to=<sha completo>` de uma release ainda em `releases/`. Não há build, rsync nem migração; só a troca de `current` e a recarga. Por isso toda migração precisa ser de expansão (criar coluna/tabela/índice, nunca remover nem renomear o que a release anterior usa); a remoção vem numa migração posterior, depois que nenhuma release em uso depende do que sai (expand/contract). O log do deploy que falhou já indica o `rollback_to` da release anterior. O nome da release em produção é o SHA da `develop` ensaiado no DEV, e não o do commit de mesclagem na `main`: use o que aparece em "Release anterior" no log da última publicação. Com o SHA da `main`, a reversão é recusada sem alterar nada.

**Trava de dados (REI-926).** Fora do DEV, nenhuma publicação pode apagar dado real (condição do Jorge para a publicação automática, 23/12/2026). Com migrações pendentes, o deploy segue esta ordem e para no primeiro problema, com o banco e o sistema como estavam:

1. **confere** cada comando (`migrate.mjs --check-data`, só leitura). Passam só os reconhecidos como seguros (`apps/law-api/scripts/migration-safety.ts`): criar tabela, índice ou coluna, inserir, ampliar `ENUM`/`VARCHAR`, preencher coluna nova ou nula e criar gatilho que só recusa a operação. Apagar, remover, renomear, sobrescrever e o que a leitura não reconhece são recusados. A linha `-- contrato:` vale só no DEV;
2. **faz o backup** pelo wrapper de root `/usr/local/sbin/fokus-law-backup-<sufixo>` e exige a confirmação dele;
3. **aplica** com `--protect-data`, que repete a conferência já com a trava de execução.

Banco sem nenhuma tabela dispensa os passos 1 e 2: é a primeira instalação. Se ela parar no meio, o banco deixa de contar como novo, e a trava recusa continuar: apague e recrie o banco ainda vazio, à mão. A trava cobre as publicações; exclusões feitas por uma pessoa na tela seguem as permissões e a auditoria do sistema.

Migrador (`apps/law-api/scripts/migrate.ts`): uma execução por vez (`GET_LOCK`), checksum de cada arquivo aplicado (editar ou renomear migração aplicada derruba a execução), `--list` só lista. DDL no MySQL não é transacional: migração que falha no meio fica pela metade e exige correção manual antes de rodar de novo.

## 13. HSTS no vhost

A API e o Next já enviam `Strict-Transport-Security: max-age=31536000; includeSubDomains` em produção, mas o cabeçalho deve estar também no vhost do CloudPanel (bloco `server` de 443 do site), para valer em qualquer resposta do nginx, inclusive erros:

```nginx
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
```

O passo "Conferir publicação" do deploy avisa quando o vhost não o envia. Não use `preload` sem decisão própria: é irreversível na prática.

## 14. Backup off-site cifrado e timer (REI-688)

O backup local (seção 9) continua no VPS; a cópia para fora é feita por `offsite-backup.sh`, cifrada com `age` para uma chave pública e enviada com `rclone`. Instalação, como root:

1. `apt install age` e `rclone` (https://rclone.org/install/). Gere o par de chaves fora do servidor (`age-keygen -o fokus-law-backup.key`); a chave privada fica com o Jorge, fora do VPS; só a pública (`age1...`) vai ao servidor.
2. Configure um remoto do rclone em `/root/.config/rclone/rclone.conf` (modo 600) para o bucket de destino (R2 ou S3), com credencial que só grava e lista nesse bucket.
3. Crie `/root/.fokus-offsite.env` (modo 600) com `OFFSITE_REMOTE`, `AGE_RECIPIENT`, `OFFSITE_RETENTION_DAYS` e, opcionalmente, `BACKUP_HEARTBEAT_URL` (monitor "push" do Uptime Kuma: sem toque diário, alerta).
4. `bash deploy/law-dev/ops/install-ops.sh` instala os scripts, o wrapper `fokus-law-offsite-backup` e as unidades `fokus-law-backup.service` e `.timer` (todo dia às 02:30 de Salvador: dump local e, se ele der certo, cópia off-site).

Pela GitHub Actions: `law-dev-ops.yml` ganhou a operação `offsite-backup`. Restauração a partir do remoto (ensaio): `bash restore-offsite-backup.sh <nome.sql.gz> <chave privada> [banco de ensaio]` baixa, confere os dois checksums, decifra e chama `restore-dev-database.sh`. O ensaio no próprio servidor continua pendente (checklist em `docs/security/checklist-entrada-producao-law.md`).

**Produção e Fokus Lead:** `copias-producao.sh` cria a configuração do envio a partir da do DEV, com a mesma chave pública e uma pasta própria para cada um, ao lado da do DEV. A produção guarda fora os mesmos dias do DEV; o Fokus Lead, 7 dias (decisão do Jorge de 25/12/2026).

**Alerta geral das cópias:** `fokus-copias-alerta` roda todo dia às 04:00 de Salvador e confere as cópias do CloudPanel, do Law e do Fokus Lead, com o envio para fora. O toque no monitor, antes dado pelo DEV sozinho, passa a sair só com todas em dia; se alguma falhar, ele informa a falha e o monitor manda o e-mail. `fokus-copias-alerta testar` simula uma falha para conferir o e-mail.

**Etapa 8, parte do servidor:** depois da primeira publicação, `bash deploy/law-dev/conferir-producao.sh` faz uma cópia do banco de produção, restaura em `fokus_prod_restore_ensaio`, compara as contagens e apaga o ensaio. Depois de um "sim", junta num alerta só o Law de produção e as cópias. O servidor tem um monitor no Better Stack, e cada toque nele encerra o alerta aberto: o antigo toque do DEV (`/etc/cron.d/fokus-law-health`, a cada 30 minutos) fazia uma falha das cópias parecer resolvida. Agora só `fokus-law-prod-saude` dá o toque, a cada 5 minutos, quando a API, o banco e o site respondem e a última conferência das cópias foi boa e tem menos de 26 horas; na segunda falha seguida, informa o motivo. No Better Stack, o monitor precisa esperar um toque a cada 5 minutos, com 10 de tolerância: com o prazo antigo, de um dia, a queda do servidor inteiro só seria avisada no dia seguinte. A linha antiga do DEV fica comentada, com cópia em `/root/.fokus-etapa8-<data>`, e o DEV fica sem alerta de queda. Por fim, conta nos registros linhas com CPF, número de processo ou sessão, sem mostrá-las, define o formato `law_private` em `/etc/nginx/conf.d` (só a definição, retirada se o nginx a recusar) e mostra as linhas que faltam no vhost do CloudPanel.

**Etapa 9, limpeza dos testes:** `bash deploy/law-dev/limpar-testes.sh` esvazia o Law de produção antes do primeiro dado real, inclusive a auditoria dos testes. Ficam a unidade, as contas com seus perfis, a assinatura enviada pelo Cloud e as tabelas públicas do CNJ; não é preciso ligar a unidade de novo. Só funciona enquanto tudo for do roteiro de testes (os dois processos fictícios, nomes começados por TESTE, Agenda e suporte vazios e no máximo duas contas que já entraram): um registro diferente e ele para sem alterar nada. Faz uma cópia do banco, exige a palavra `apagar` e trava as tabelas enquanto confere de novo e apaga, para nada entrar no meio.

## 15. Logs e rotação

`prepare-server.sh` instala o `pm2-logrotate` (20 MB por arquivo, 14 arquivos, comprimidos, rotação diária). A API grava avisos e informações no stdout e erros e fatais no stderr, então `pm2 logs --err fokus-law-api` mostra as exceções (antes ficavam só no `out.log`). Na produção, `copias-producao.sh` acrescenta `/etc/logrotate.d/law-fokus-prod-api` e ajusta a rotação do Nginx do site para 14 dias. Toda resposta leva `x-request-id`, que aparece nas linhas de log da mesma requisição.
