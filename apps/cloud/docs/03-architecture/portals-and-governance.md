# Portais e governança

## Ambientes

| Ambiente | Entrada | Identidade | Escopo |
| --- | --- | --- | --- |
| Portal do cliente | `/acesso` e `/portal` | `users`, CPF e senha | Perfil, empresa ativa, usuários e assinaturas próprias. |
| Backoffice Fokus | `/?acesso=administrativo` e `/backoffice` | `platform_admins`, e-mail, senha e MFA por aplicativo autenticador (TOTP) | Operação da plataforma. |

As sessões usam guards diferentes (`web` e `platform`). Uma sessão de cliente
não autoriza rotas `/api/backoffice`, e uma conta interna não aparece como
usuário de empresa.

## Matriz de permissões

| Ação | Usuário/Gestor | Admin da empresa | Superadmin Fokus |
| --- | --- | --- | --- |
| Perfil próprio | Sim | Sim | Não pelo portal |
| Usuários e administração da empresa | Não | Sim | Consulta no backoffice |
| Assinaturas e alterações comerciais próprias | Consulta | Sim | Gestão global |
| Empresas, vouchers e métricas globais | Não | Não | Sim |
| Reset assistido de senha | Não | Não | Sim, com ticket e motivo |

## Cobrança e suporte

Assinaturas guardam ciclo, vigência e identificador da recorrência no provedor.
Upgrade é registrado para aplicação imediata após cobrança proporcional;
downgrade e cancelamento ficam agendados para o término da vigência. Suspensão
e reativação do backoffice são imediatas e auditadas.

Todo reset de senha pelo suporte cria um token de redefinição, exige ticket e
motivo e envia notificação ao e-mail confirmado. Nenhuma senha é exibida ou
definida diretamente pelo backoffice.

## Métricas de uso

Law e Lead enviam `POST /api/integrations/usage` com os cabeçalhos
`X-Fokus-Usage-Key` (id da credencial da origem) e `X-Fokus-Usage-Secret`. O
payload diário inclui `company_id`, `product_code`, `reported_on`, `active_users`,
`licensed_seats`, `used_seats`, `key_records`, `last_activity_at` e métricas
agregadas opcionais.

Cada origem tem credencial própria (REI-176), criada com
`php artisan usage:credentials create --product=law --name="<origem>"`. O
segredo aparece uma única vez e o Cloud guarda só o hash. A credencial:

- só grava métricas do produto dela;
- quando criada com `--company=<id>`, só grava métricas dessa empresa;
- sem `--company`, grava de qualquer empresa com assinatura do produto em
  `ativa`, `inadimplente`, `suspensa` ou `cancelamento_agendado`.

Fora disso a resposta é 403, a mesma para empresa sem assinatura e para empresa
inexistente, e a recusa fica na auditoria da plataforma
(`usage_ingestion_denied`). Cada snapshot guarda em `credential_id` a origem da
última gravação. `metrics` aceita até 32 pares com nome em snake_case de até 64
caracteres e valor numérico ou booleano. Rotação e revogação: ver
`docs/09-operations/production-security-runbook.md`. O segredo não deve ser
exposto ao navegador.

## Implantação

Defina `FOKUS_INITIAL_SUPERADMIN_NAME`, `FOKUS_INITIAL_SUPERADMIN_EMAIL` e
`FOKUS_INITIAL_SUPERADMIN_PASSWORD`, execute migrations e rode
`php artisan fokus:provision-superadmin` uma única vez. Remova a senha inicial
do ambiente após o provisionamento.
