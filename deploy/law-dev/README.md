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
LAW_CSRF_SECRET=...
CORS_ORIGIN=https://law.ios1vcrime.com.br
CLOUD_OIDC_ISSUER=https://dev.fokuscloud.com.br
CLOUD_OIDC_AUDIENCE=...            # audiência definida pelo Cloud para o módulo
```

`shared/migrate.env`: as mesmas linhas `LAW_DATABASE_*`, com `LAW_DATABASE_USER=fokus_migr`.

`shared/web.env`:

```dotenv
CLOUD_OIDC_ISSUER=https://dev.fokuscloud.com.br
CLOUD_OIDC_CLIENT_ID=fokus-law-web
CLOUD_OIDC_REDIRECT_URI=https://law.ios1vcrime.com.br/auth/callback
LAW_API_INTERNAL_URL=http://127.0.0.1:3401
# Depois do login, volta ao shell da Vara já com o módulo aberto no iframe.
LAW_WEB_POST_LOGIN_URL=https://dev.ios1vcrime.com.br/home.php?abrir=fokusexpedicoes
```

Não há segredo compartilhado com o site da Vara.

Dentro do iframe o módulo não redireciona sozinho para o login: o Cloud recusa ser emoldurado e
os navegadores bloqueiam a navegação do topo sem clique. O botão "Entrar" abre o login em página
inteira (`target="_top"`) e, concluído o login, `LAW_WEB_POST_LOGIN_URL` devolve o usuário à Vara.

## 6. Site da Vara (DEV)

No `.env` do DEV da Vara, defina somente:

```dotenv
FOKUS_MODULE_URL=https://law.ios1vcrime.com.br
```

Sem essa variável, o item "Fokus" não aparece no menu, e a página responde 404.

## 7. GitHub (environment `law-dev`)

Secrets: `LAW_DEV_SSH_KEY_B64`, `LAW_DEV_SSH_HOST`, `LAW_DEV_SSH_USER` (usuário do site fokus no CloudPanel), `LAW_DEV_SSH_KNOWN_HOSTS` (linha conferida no console, nunca obtida por `ssh-keyscan` no CI) e `LAW_DEV_PATH`.
Variables: `LAW_DEV_WEB_ORIGIN=https://law.ios1vcrime.com.br` e `LAW_DEV_FRAME_ANCESTORS=https://dev.ios1vcrime.com.br` (origens que podem emoldurar o módulo, lidas no build).

O workflow **Fokus Law — deploy DEV** é manual. Ele roda testes e tipos no runner, monta o artefato, envia por rsync, aplica as migrações com `fokus_migr`, troca o link `current`, recria os processos do PM2 a partir de `current/` e confere, por SSH no próprio servidor (o Bot Fight Mode da zona desafia o curl do CI), `/api/health`, o `frame-ancestors` e o `noindex`.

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

## 9. Verificação do servidor, backup e restauração (REI-534)

Verificação somente leitura, sem alterar nada, para rodar no servidor depois do `prepare-server.sh`. Mostra falhas e avisos e nunca imprime segredos:

```bash
bash deploy/law-dev/check-server-node.sh
# LAW_VARA_DB_NAMES="<bancos do site atual>" bash deploy/law-dev/check-server-node.sh   (recusa apontar para eles)
```

Ela confere a faixa do Node do piloto (^22.11 || ^24.11 || >=26), PM2 e `pm2-law-fokus` no systemd, portas 3400 e 3401, permissões 600 dos `.env`, o banco `fokus_dev` e os privilégios de `fokus_app`, que não podem ter DROP, ALTER, TRIGGER, CREATE, INDEX, REFERENCES nem GRANT OPTION.

Backup e restauração de teste do `fokus_dev`:

```bash
sudo bash deploy/law-dev/backup-dev-database.sh criar-conta     # uma vez; cria fokus_backup
# shared/backup.env (modo 600): LAW_BACKUP_USER=fokus_backup e LAW_BACKUP_PASSWORD=...
bash deploy/law-dev/backup-dev-database.sh backup               # dump comprimido + sha256 em backups/, retenção de 14 dias
sudo bash deploy/law-dev/backup-dev-database.sh restaurar-teste # restaura o último backup em fokus_restore_check, compara e apaga
```

A conta `fokus_backup` tem apenas leitura de `fokus_dev`, mais `TRIGGER` para o `mysqldump` incluir os gatilhos de auditoria e a leitura das rotinas (`SHOW_ROUTINE` no MySQL, `SELECT` em `mysql.proc` no MariaDB). Não tem DROP, ALTER, CREATE, INSERT, UPDATE nem DELETE. A exigência de REI-534/REI-528 sem DROP, ALTER e TRIGGER vale para `fokus_app`, que não recebe nenhum desses privilégios. Sem a leitura de rotinas, o `mysqldump` omite procedimentos sem erro; por isso a restauração de teste compara também as rotinas.

Os scripts de backup foram exercitados com MariaDB 10.11 local (dump, checksum adulterado detectado, restauração com comparação de tabelas, gatilhos e rotinas, e reprovação de `fokus_app` com ALTER). O MySQL 8.4 do servidor ainda precisa do mesmo ciclo, com o `SHOW_ROUTINE` no lugar do `mysql.proc`.
