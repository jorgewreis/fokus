# Implantação DEV do módulo do Fokus no VPS da Vara

Decisão e fluxo de identidade: `docs/architecture/vara-modulo-embutido.md`. Este guia cobre só o DEV. Produção terá workflow e aprovação próprios.

## 1. CloudPanel (uma vez)

1. Crie um site **Node.js** para `fokus-dev.ios1vcrime.com.br`, com porta da aplicação 3400 e Node.js 24. Aponte o DNS do subdomínio para o VPS e emita o certificado Let's Encrypt pelo painel.
2. No vhost desse site (não no do PHP), acrescente antes do `location /` existente:

   ```nginx
   location /api/ {
     proxy_pass http://127.0.0.1:3401/;
     proxy_set_header Host $host;
     proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
     proxy_set_header X-Forwarded-Proto $scheme;
     client_max_body_size 1m;
   }
   ```

3. Instale o PM2 para o usuário do site (`npm install -g pm2`) e registre o início automático (`pm2 startup`, conforme o painel orientar).
4. Crie o banco MySQL `fokus_dev` com **duas** contas. A primeira é `fokus_migr`, com `ALL` no banco, usada só nas migrações, que criam tabelas e gatilhos. A segunda é `fokus_app`, só com `SELECT, INSERT, UPDATE, DELETE`, usada pela aplicação, sem DROP/ALTER/TRIGGER (REI-534). Nenhuma das duas tem acesso ao banco do site da Vara. Se o binlog estiver ativo, a migração 022 precisa de `log_bin_trust_function_creators=1` ou de conta privilegiada.

## 2. Diretório e segredos

Raiz do site (secret `LAW_DEV_PATH`), com `releases/`, `current` (link) e `shared/`. Crie `shared/` com modo 700 e os arquivos abaixo com modo 600. Gere cada segredo com `openssl rand -base64 48`, e a chave TOTP com `openssl rand -base64 32`.

`shared/api.env`:

```dotenv
LAW_DATABASE_HOST=127.0.0.1
LAW_DATABASE_PORT=3306
LAW_DATABASE_NAME=fokus_dev
LAW_DATABASE_USER=fokus_app
LAW_DATABASE_PASSWORD=...
LAW_CPF_IDENTITY_SECRET=...            # estável; trocar invalida vínculos
LAW_CSRF_SECRET=...
CORS_ORIGIN=https://fokus-dev.ios1vcrime.com.br
LAW_LEGACY_BRIDGE_ENABLED=true
LAW_LEGACY_BRIDGE_ISSUER=urn:ios1vcrime:legado-dev
LAW_LEGACY_BRIDGE_SECRET=...           # igual a FOKUS_BRIDGE_SECRET do site
LAW_LEGACY_BRIDGE_ORIGIN=https://dev.ios1vcrime.com.br
LAW_LEGACY_BRIDGE_TOTP_URL=https://fokus-dev.ios1vcrime.com.br/auth/totp
LAW_TOTP_ENCRYPTION_KEY=...            # 32 bytes em base64; perdê-la exige novo cadastro de todos
LAW_TOTP_ISSUER_LABEL=Fokus Vara DEV
```

`shared/migrate.env`: as mesmas linhas `LAW_DATABASE_*`, com `fokus_migr`.

`shared/web.env`:

```dotenv
LAW_LEGACY_LOGIN_URL=https://dev.ios1vcrime.com.br/frame.php?page=fokusexpedicoes
```

No `.env` do site DEV da Vara:

```dotenv
FOKUS_MODULE_URL=https://fokus-dev.ios1vcrime.com.br
FOKUS_BRIDGE_ISSUER=urn:ios1vcrime:legado-dev
FOKUS_BRIDGE_SECRET=...                # igual a LAW_LEGACY_BRIDGE_SECRET
```

Sem `FOKUS_MODULE_URL`, o item “Fokus” não aparece no menu, e a página responde 404.

## 3. GitHub (environment `law-dev`)

Secrets: `LAW_DEV_SSH_KEY_B64`, `LAW_DEV_SSH_HOST`, `LAW_DEV_SSH_USER` (usuário do site Node no CloudPanel), `LAW_DEV_SSH_KNOWN_HOSTS` (linha conferida no console, nunca obtida por `ssh-keyscan` no CI) e `LAW_DEV_PATH`.
Variables: `LAW_DEV_WEB_ORIGIN=https://fokus-dev.ios1vcrime.com.br` e `LAW_DEV_FRAME_ANCESTORS=https://dev.ios1vcrime.com.br`.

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
