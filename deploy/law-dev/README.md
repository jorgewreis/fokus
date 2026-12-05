# Implantação DEV do módulo do Fokus no VPS da Vara

Decisão e fluxo de identidade: `docs/architecture/vara-modulo-embutido.md`. Este guia cobre só o DEV. Produção terá workflow e aprovação próprios.

## 1. CloudPanel (uma vez)

Decisão do Jorge (04/12/2026): o módulo é publicado no **site fokus já existente** no CloudPanel e responde no **domínio fokuscloud.com.br**, no endereço reservado ao Law, `https://law.fokuscloud.com.br`. Ele não ganha um subdomínio da Vara.

1. Hoje uma regra do Cloudflare redireciona `law.fokuscloud.com.br` para o app Cloud (ver `apps/cloud/.github/DEPLOYMENT.md`). Essa regra precisa sair, o DNS deve apontar para o VPS e o certificado de origem precisa incluir o nome `law`. Isso é feito pelo Jorge no Cloudflare, e o deploy não mexe em DNS.
2. No vhost de `law.fokuscloud.com.br` dentro do site fokus, encaminhe `/` para o law-web (127.0.0.1:3400) e `/api/` para a law-api:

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

   Confira antes se as portas 3400 e 3401 estão livres no VPS.

**Abertura direta bloqueada.** Desde 04/12/2026, uma regra de firewall personalizada do Cloudflare (zona fokuscloud.com.br, "Fokus Vara - bloquear abertura direta de law") recusa com 403 qualquer requisição a `law.fokuscloud.com.br` cujo `Sec-Fetch-Dest` não seja `iframe`, `empty` (fetch), `script`, `style`, `image`, `font`, worker ou `manifest`. Isso cobre quem digita o endereço, links abertos na aba, robôs e clientes sem esse cabeçalho. A entrada pelo iframe do site da Vara e as chamadas do próprio módulo passam normalmente.

**Iframe entre sites.** Como o site da Vara (ios1vcrime.com.br) e o módulo (fokuscloud.com.br) são sites diferentes, os cookies do módulo são emitidos como `SameSite=None; Secure; Partitioned` (CHIPS), com `LAW_COOKIE_SITE=cross-site-embed`. Esses cookies ficam isolados por site que embute o módulo. Chrome, Edge e Firefox os aceitam. O Safari passou a suportá-los na versão 18.4, mas há relatos de falhas, então o Safari precisa entrar na homologação. A proteção contra CSRF continua pela conferência de `Origin` e pelo token.

3. Instale o PM2 para o usuário do site (`npm install -g pm2`) e registre o início automático (`pm2 startup`, conforme o painel orientar).
4. Crie o banco MySQL `fokus_dev` com **duas** contas. A primeira é `fokus_migr`, com `ALL` no banco, usada só nas migrações, que criam tabelas e gatilhos. A segunda é `fokus_app`, só com `SELECT, INSERT, UPDATE, DELETE`, usada pela aplicação, sem DROP/ALTER/TRIGGER (REI-534). Nenhuma das duas tem acesso ao banco do site da Vara. Se o binlog estiver ativo, a migração 022 precisa de `log_bin_trust_function_creators=1` ou de conta privilegiada.

   Use o script `create-dev-database.sh` deste diretório, rodado uma vez como administrador no terminal do servidor (`sudo bash deploy/law-dev/create-dev-database.sh`). Ele cria o banco e as duas contas, pede as senhas sem eco, aplica os privilégios exatos e confere o resultado com `SHOW GRANTS`. Não crie as contas pelo painel do CloudPanel, porque o formulário concede acesso total ao usuário criado.

## 2. Diretório e segredos

O restante do servidor (pasta do módulo, PM2 e arquivos de segredos em `shared/`) é preparado uma vez pelo script `prepare-server.sh` deste diretório, rodado como root. Ele gera os segredos no próprio servidor sem exibi-los e pede, sem eco, só as senhas das contas do MySQL. A chave de deploy é gerada no servidor e sua parte privada vai direto para o secret `LAW_DEV_SSH_KEY_B64`, sem passar por chat.

Diretório do módulo dentro do site fokus (secret `LAW_DEV_PATH`, por exemplo `~/law-modulo`, fora da raiz pública do Cloud), com `releases/`, `current` (link) e `shared/`. Crie `shared/` com modo 700 e os arquivos abaixo com modo 600. Gere cada segredo com `openssl rand -base64 48`, e a chave TOTP com `openssl rand -base64 32`.

`shared/api.env`:

```dotenv
LAW_DATABASE_HOST=127.0.0.1
LAW_DATABASE_PORT=3306
LAW_DATABASE_NAME=fokus_dev
LAW_DATABASE_USER=fokus_app
LAW_DATABASE_PASSWORD=...
LAW_CPF_IDENTITY_SECRET=...            # estável; trocar invalida vínculos
LAW_CSRF_SECRET=...
CORS_ORIGIN=https://law.fokuscloud.com.br
LAW_COOKIE_SITE=cross-site-embed
LAW_LEGACY_BRIDGE_ENABLED=true
LAW_LEGACY_BRIDGE_ISSUER=urn:ios1vcrime:legado-dev
LAW_LEGACY_BRIDGE_SECRET=...           # igual a FOKUS_BRIDGE_SECRET do site
LAW_LEGACY_BRIDGE_ORIGIN=https://dev.ios1vcrime.com.br
LAW_LEGACY_BRIDGE_TOTP_URL=https://law.fokuscloud.com.br/auth/totp
LAW_TOTP_ENCRYPTION_KEY=...            # 32 bytes em base64; perdê-la exige novo cadastro de todos
LAW_TOTP_ISSUER_LABEL=Fokus Vara DEV
```

`shared/migrate.env`: as mesmas linhas `LAW_DATABASE_*`, com `fokus_migr`.

`shared/web.env`:

```dotenv
LAW_LEGACY_LOGIN_URL=https://dev.ios1vcrime.com.br/frame.php?page=fokusexpedicoes
# Login pelo Fokus Cloud (OIDC com MFA); sem estas três, "Entrar" cai em LAW_LEGACY_LOGIN_URL.
CLOUD_OIDC_ISSUER=https://dev.fokuscloud.com.br
CLOUD_OIDC_CLIENT_ID=fokus-law-web
CLOUD_OIDC_REDIRECT_URI=https://law.ios1vcrime.com.br/auth/callback
# Depois do login, volta ao shell da Vara já com o módulo aberto no iframe.
LAW_WEB_POST_LOGIN_URL=https://dev.ios1vcrime.com.br/home.php?abrir=fokusexpedicoes
```

Dentro do iframe o módulo não redireciona sozinho para o login: o Cloud recusa ser emoldurado e
os navegadores bloqueiam a navegação do topo sem clique. O botão "Entrar" abre o login em página
inteira (`target="_top"`) e, concluído o login, `LAW_WEB_POST_LOGIN_URL` devolve o usuário à Vara.

No `.env` do site DEV da Vara:

```dotenv
FOKUS_MODULE_URL=https://law.fokuscloud.com.br
FOKUS_BRIDGE_ISSUER=urn:ios1vcrime:legado-dev
FOKUS_BRIDGE_SECRET=...                # igual a LAW_LEGACY_BRIDGE_SECRET
```

Sem `FOKUS_MODULE_URL`, o item “Fokus” não aparece no menu, e a página responde 404.

## 3. GitHub (environment `law-dev`)

Secrets: `LAW_DEV_SSH_KEY_B64`, `LAW_DEV_SSH_HOST`, `LAW_DEV_SSH_USER` (usuário do site fokus no CloudPanel), `LAW_DEV_SSH_KNOWN_HOSTS` (linha conferida no console, nunca obtida por `ssh-keyscan` no CI) e `LAW_DEV_PATH`.
Variables: `LAW_DEV_WEB_ORIGIN=https://law.fokuscloud.com.br` e `LAW_DEV_FRAME_ANCESTORS=https://dev.ios1vcrime.com.br`.

O workflow **Fokus Law — deploy DEV** é só manual. Ele compila e testa no runner, envia o artefato pronto por rsync, roda as migrações com a conta de migração, troca o link `current`, recarrega o PM2 e confere `/api/health` e o cabeçalho `frame-ancestors`.

## 4. Cadastro inicial (SQL, conta de migração)

Use `issuer` igual a `LAW_LEGACY_BRIDGE_ISSUER` e `subject` igual a `usuarios.id_usuario` do site:

```sql
INSERT INTO law_organizations (organization_id, display_name) VALUES ('tjba', 'Tribunal de Justiça da Bahia');
INSERT INTO law_units (organization_id, unit_id, display_name) VALUES ('tjba', '1vcrime-ilheus', '1ª Vara Crime de Ilhéus');
INSERT INTO law_module_entitlements (organization_id, module_code, status) VALUES ('tjba', 'fokus_law', 'active');

-- Repita para cada servidor (role_code: administrator | lead | server)
INSERT INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id)
  VALUES ('urn:ios1vcrime:legado-dev', '<id_usuario>', 'tjba', '1vcrime-ilheus');
INSERT INTO law_user_unit_roles (issuer, subject, organization_id, unit_id, role_code)
  VALUES ('urn:ios1vcrime:legado-dev', '<id_usuario>', 'tjba', '1vcrime-ilheus', 'lead');
```

O catálogo de trabalho da unidade (espaço, fluxo, colunas e tipos de tarefa) ainda precisa de carga inicial própria antes do uso real do Kanban.

Para redefinir o autenticador de um usuário, use `DELETE FROM law_user_totp_factors WHERE issuer = ? AND subject = ?;`.
