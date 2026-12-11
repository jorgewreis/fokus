# Sistema (REI-711): configuração e publicação no Law DEV

## Novidades de configuração
- **Migrações 063 a 066** (Agenda, substituições e afastamentos, resumo da unidade, ofertas do plano). Rodam com `npm run db:migrate --workspace @fokus/law-api` usando as credenciais de migração (`shared/migrate.env`). São aditivas. A 066 só acrescenta uma coluna JSON anulável.
- **Law API** (`api.env`): `LAW_UNIT_PROJECTION_SECRET` (mínimo 32 bytes, igual ao do Cloud) e `LAW_CLOUD_PORTAL_URL` (endereço do portal do Cloud do ambiente, ex.: `https://dev.fokuscloud.com.br/portal/fokus-law`, sem barra final). Sem o segredo, o Law não recebe o resumo da unidade; sem o endereço, o botão "Gerenciar no portal" não aparece. O motivo dos afastamentos reutiliza `LAW_CPF_IDENTITY_SECRET`: não há segredo novo para isso e ele não pode ser trocado.
- **Cloud** (`.env`): `LAW_API_URL`, `LAW_OIDC_ISSUER` e o mesmo `LAW_UNIT_PROJECTION_SECRET`. O comando `law:project-unit-summaries` roda a cada 15 minutos pelo agendador do Laravel (o cron do `schedule:run` precisa estar ativo). Para forçar: `php artisan law:project-unit-summaries`.
- **Perfis padrão:** as novas permissões já vêm nos perfis padrão (ver tabela). Perfis personalizados existentes não ganham permissões novas sozinhos: conferir em Sistema > Perfis.

## Permissões
| Permissão | Tela ou ação | Perfis padrão |
|---|---|---|
| profiles.read | Usuários, Perfis | Magistrada, Chefia, Administrador |
| profiles.manage | alterar matriz e acessos | Administrador |
| substitutes.manage | cadastrar substituições | Magistrada, Chefia |
| agenda.manage | criar e editar eventos da Agenda | Magistrada, Chefia, Administrador |
| absences.manage | afastamentos e seu motivo | Magistrada, Chefia |
| unit.policies.manage | ligar e desligar políticas | Administrador |
| subscription.read | tela Assinatura | Administrador |
| audit.read | Auditoria | Magistrada, Chefia, Administrador |
| work.read, process.read, person.read | Agenda e Unidade (consulta) | todos os perfis com acesso ao módulo |

## Passo a passo da publicação (resumo; o roteiro detalhado segue em mensagem ao Jorge)
1. Conferir que o PR da série está na `develop` e o CI verde.
2. No servidor DEV, atualizar o código no repositório do ambiente, reconstruir a imagem do app sem reiniciar o banco (banco em tmpfs) e subir só o app.
3. Aplicar as migrações 063 a 066 e conferir a tabela `schema_migrations`.
4. Incluir as variáveis novas na Law API e no Cloud DEV e reiniciar apenas esses serviços.
5. Conferir `/sistema/agenda`, carregar os feriados nacionais de 2027 e lançar os locais.
6. Executar o roteiro de homologação (`docs/testing/sistema-homologacao.md`).
