# Implantação DEV do módulo Expedições no VPS da Vara

Decisão e desenho de identidade: `docs/architecture/vara-modulo-embutido.md`. Este guia cobre somente o DEV. Produção terá workflow e aprovação próprios.

Desde 05/12/2026 o módulo é exibido num iframe do shell da Vara e publicado em `law.ios1vcrime.com.br` (cookies de primeira parte). O emissor OIDC do DEV é `dev.fokuscloud.com.br`, instalado com `deploy/cloud-dev/install-cloud-dev.sh`. Os passos 1 e 2 abaixo descrevem a primeira publicação em `law.fokuscloud.com.br`; os demais já usam os endereços atuais.

## 1. Cloudflare (zona fokuscloud.com.br)

1. A regra antiga de redirecionamento de `law.fokuscloud.com.br` para o site do produto foi removida em 04/12/2026. As regras "Apex para www" e "Fokus Lead" permanecem.
2. O DNS `law` já aponta para o VPS (72.60.250.46, com proxy). Mantenha assim.
3. A regra de firewall personalizada "Fokus Vara - bloquear abertura direta de law" fica ativa. Ela recusa com 403 a abertura direta na barra do navegador e permite as chamadas do módulo e as navegações vindas do site da Vara ou do Cloud. Não a altere sem conferir os casos com o rastreador de requisições: digitar o endereço, link vindo de `dev.ios1vcrime.com.br`, chamada `fetch` do módulo e requisição sem cabeçalhos.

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
```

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

O workflow **Fokus Law — deploy DEV** é manual. Ele roda testes e tipos no runner, monta o artefato, envia por rsync, aplica as migrações com `fokus_migr`, troca o link `current`, recria os processos do PM2 a partir de `current/` e confere, por SSH no próprio servidor (o Bot Fight Mode da zona desafia o curl do CI), `/api/health`, o `frame-ancestors` e o `noindex`.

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

## 9. Backup e restauração do banco (REI-534)

Conta de backup, criada pelo administrador do MySQL, somente leitura sobre `fokus_dev`:

```sql
CREATE USER 'fokus_backup'@'127.0.0.1' IDENTIFIED BY '...';
GRANT SELECT, SHOW VIEW, LOCK TABLES, TRIGGER, EVENT ON fokus_dev.* TO 'fokus_backup'@'127.0.0.1';
```

Ela não tem INSERT, UPDATE, DELETE, DROP nem ALTER, e não é usada pela aplicação nem pelas migrações. As credenciais ficam em `/root/.fokus-backup.cnf` (dono root, modo 600, formato `[client]`, com `host=127.0.0.1` e `port=3306`). Ficam fora de `shared/`: a conta tem TRIGGER, que permite remover os gatilhos de auditoria da migração 022, então o usuário do site, que executa a aplicação, não pode lê-las.

- `backup-dev-database.sh`, executado como root (por exemplo, por um timer do systemd), gera `/var/backups/fokus-law/fokus_dev-AAAAMMDD-HHMMSS.sql.gz` com o respectivo `.sha256`, dono root e modo 600, fora do alcance do usuário do site, e remove backups com mais de 14 dias (`RETENTION_DAYS`). Usa `--single-transaction`, portanto não bloqueia as tabelas InnoDB.
- `restore-dev-database.sh`, executado como root, valida o checksum e restaura o backup em um banco de ensaio. O destino precisa começar por `fokus_dev_restore_`, nunca pode ser `fokus_dev`, e a contagem de tabelas e gatilhos é comparada com a origem. As credenciais do administrador ficam em arquivo de modo 600 indicado por `ADMIN_CNF`.

Rotinas (procedures e functions) não entram no backup: o MySQL exige o privilégio ALTER ROUTINE para exibir sua definição, e esse privilégio permite também DROP. O projeto usa gatilhos (migração 022), que entram no backup pelo privilégio TRIGGER. Se rotinas forem criadas, esta decisão deve ser revisada.

Ensaio de restauração: `bash restore-dev-database.sh /var/backups/fokus-law/<arquivo>.sql.gz fokus_dev_restore_ensaio`. O ensaio foi executado localmente com MySQL 8.0.46 (a produção usa Percona 8.4): as contagens coincidiram e o gatilho e os bytes binários foram preservados. O ensaio no próprio servidor ainda deve ser feito antes de o banco receber dados reais.

## 10. Verificação somente leitura do servidor (REI-534)

`check-server-node.sh` confere, sem alterar nada, a versão do Node (faixa do piloto), o PM2 e o systemd, as portas, o espaço, as permissões dos `.env` e a separação entre `fokus_dev` e os bancos da Vara. Rode no servidor como root ou como o usuário do site: `bash deploy/law-dev/check-server-node.sh`. Ele não substitui o ensaio de restauração com a conta `fokus_backup`, que ainda é pendente no servidor.
