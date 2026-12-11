# Contatos (REI-739): configuração e publicação no Law DEV

## Novidades de configuração
- **Migração 071** (regras do cadastro, REI-705): acrescenta `category` e `is_primary` a `law_person_phones`, cria `law_person_whatsapps` e preenche os telefones já cadastrados (categoria pelo formato do número; o primeiro de cada pessoa vira o principal). É aditiva e roda com `npm run db:migrate --workspace @fokus/law-api` usando as credenciais de migração (`shared/migrate.env`).
- **Sem variáveis novas** na API, na web ou no Cloud.
- **Perfis:** não há permissão nova. A exclusão de pessoa exige `person.manage` e o perfil Magistrada ou Chefia, conferido na API.

## Passo a passo da publicação no Law DEV
Os comandos assumem o desenho documentado em `deploy/law-dev/README.md`.

1. No GitHub, abra Actions, escolha "Fokus Law — deploy DEV", clique em "Run workflow" e deixe `ref` como `develop` (ou a branch do PR, para testar antes do merge). O fluxo testa, monta o pacote, aplica a migração 071, troca a versão ativa, reinicia o PM2 e confere a saúde.
2. Confira a migração aplicada: `mysql -h127.0.0.1 -ufokus_migr -p fokus_dev -e "SELECT migration_name FROM law_schema_migrations WHERE migration_name >= '071' ORDER BY 1"`
3. Confira a saúde: `curl -s http://127.0.0.1:3401/health`
4. Percorra o roteiro `docs/testing/contatos-homologacao.md`.

Voltar atrás: a versão anterior continua em `releases/`. A migração só acrescentou colunas e uma tabela, então basta trocar o link `current` e reiniciar.
