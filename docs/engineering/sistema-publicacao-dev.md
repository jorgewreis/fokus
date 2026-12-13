# Sistema (REI-711): configuração e publicação no Law DEV

## Novidades de configuração
- **Migrações 063 a 066** (Agenda, substituições e afastamentos, resumo da unidade, ofertas do plano). Rodam com `npm run db:migrate --workspace @fokus/law-api` usando as credenciais de migração (`shared/migrate.env`). São aditivas. A 066 só acrescenta uma coluna JSON anulável.
- **Law API** (`api.env`): `LAW_UNIT_PROJECTION_SECRET` (mínimo 32 bytes, igual ao do Cloud) e `LAW_CLOUD_PORTAL_URL` (endereço do portal do Cloud do ambiente, ex.: `https://dev.fokuscloud.com.br/portal/fokus-law`, sem barra final). Sem o segredo, o Law não recebe o resumo da unidade; sem o endereço, o botão "Gerenciar no portal" não aparece. O motivo dos afastamentos reutiliza `LAW_CPF_IDENTITY_SECRET`: não há segredo novo para isso e ele não pode ser trocado.
- **Law API, documentação da API** (`api.env`, opcional): `LAW_API_DOCS=on` serve `/openapi.json` e a referência navegável em `/docs/` sem sessão. Só em DEV e homologação; produção não liga.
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

## Passo a passo da publicação no Law DEV

Antes de começar: a série está toda na `develop`. Os comandos abaixo assumem o desenho documentado em `deploy/law-dev/README.md` (Law no PM2 com o usuário `law-fokus`, em `/home/law-fokus/law-modulo`, e Cloud DEV com o usuário `fokuscloud-dev`). Se o servidor tiver mudado desde então, confira cada caminho antes de rodar.

### Parte 1. Cloud DEV (envia os dados da unidade ao Law)
1. Entre no servidor como root e atualize o Cloud (baixa a `develop`, roda as migrações e limpa os caches):
   `bash /home/fokuscloud-dev/fokus/deploy/cloud-dev/install-cloud-dev.sh`
2. Configure o segredo compartilhado e o endereço da API (o comando reaproveita o segredo se já existir e não exibe valor algum; ele também recarrega o `fokus-law-api`):
   `bash /home/fokuscloud-dev/fokus/deploy/cloud-dev/install-cloud-dev.sh projecao`
3. O Cloud DEV não tem agendador. Para o resumo seguir a cada 15 minutos, crie uma linha no cron do usuário do site: `crontab -u fokuscloud-dev -e` e acrescente
   `*/15 * * * * cd /home/fokuscloud-dev/fokus/apps/cloud && php8.5 artisan law:project-unit-summaries >/dev/null 2>&1`
4. Para enviar agora, sem esperar: `su - fokuscloud-dev -s /bin/bash -c "cd fokus/apps/cloud && php8.5 artisan law:project-unit-summaries"`. A saída informa quantas unidades foram enviadas.

### Parte 2. Law DEV (API e telas)
1. Acrescente a variável do portal no arquivo da API (um valor só, sem barra no fim). Exemplo, ajuste o endereço se o portal do DEV for outro:
   `echo 'LAW_CLOUD_PORTAL_URL=https://dev.fokuscloud.com.br/portal/fokus-law' >> /home/law-fokus/law-modulo/shared/api.env`
   Confirme sem exibir segredos: `grep -c '^LAW_UNIT_PROJECTION_SECRET=' /home/law-fokus/law-modulo/shared/api.env` deve responder 1, e o mesmo valor precisa estar no `.env` do Cloud (a Parte 1 já fez isso).
2. No GitHub, abra Actions, escolha "Fokus Law — deploy DEV", clique em "Run workflow" e deixe o campo `ref` como `develop`. O fluxo testa, monta o pacote, envia, aplica as migrações 063 a 066 com a conta de migração, troca a versão ativa, reinicia o PM2 e confere a saúde do serviço.
3. Se o fluxo falhar no teste de saúde, veja o registro no próprio Actions (ele já imprime os últimos logs do PM2). A versão anterior continua em `releases/` e o banco só ganhou colunas e tabelas novas, então voltar é trocar o link `current` e reiniciar.

### Parte 3. Conferência no servidor
1. Migrações aplicadas (devem aparecer as quatro): `mysql -h127.0.0.1 -ufokus_migr -p fokus_dev -e "SELECT migration_name FROM law_schema_migrations WHERE migration_name >= '063' ORDER BY 1"`
2. Saúde: `curl -s http://127.0.0.1:3401/health`
3. Resumo recebido do Cloud: `mysql -h127.0.0.1 -ufokus_migr -p fokus_dev -e "SELECT synced_at FROM law_unit_profile"` deve trazer uma linha com data recente.

### Parte 4. Conferência no navegador
1. Entre com a conta da chefia e abra Gestão do Sistema > Agenda. Clique em "Carregar feriados nacionais", escolha 2027 e confira. Lance à mão o recesso forense e os feriados estaduais e municipais de Ilhéus.
2. Entre com o administrador e confira Unidade, Assinatura e o botão "Gerenciar no portal".
3. Percorra o roteiro `docs/testing/sistema-homologacao.md`.

### Pontos de atenção
- Perfis personalizados já existentes não ganham as permissões novas: confira em Sistema > Perfis.
- Endereço, cidade, contato e nome público da unidade ficam "não informados" até o Cloud guardá-los.
- `LAW_CPF_IDENTITY_SECRET` não pode ser trocado: ele também protege os motivos dos afastamentos.
