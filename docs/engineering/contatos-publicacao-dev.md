# Contatos (REI-739): configuração e publicação no Law DEV

## Novidades de configuração
- **Migração 071** (regras do cadastro, REI-705): acrescenta `category` e `is_primary` a `law_person_phones`, cria `law_person_whatsapps` e preenche os telefones já cadastrados (categoria pelo formato do número; o primeiro de cada pessoa vira o principal). É aditiva e roda com `npm run db:migrate --workspace @fokus/law-api` usando as credenciais de migração (`shared/migrate.env`).
- **Migração 072** (ajustes da revisão de 11/12/2026): telefone antigo sem DDD (8 dígitos de fixo ou 9 de celular) recebe o DDD 73, a categoria que a 071 deixou vazia é refeita só para número com DDD válido, e quem estava impedido de gerenciar contatos fica impedido de excluir. Também aditiva.
- **Sem variáveis novas** na API, na web ou no Cloud.
- **Perfis:** permissão nova `person.delete` ("Excluir contatos sem vínculo com processo"), concedida por padrão aos perfis base Magistrada e Chefia. O Administrador e o Servidor não a têm, mas a chefia pode concedê-la a qualquer perfil em Sistema > Perfis. A exclusão exige `person.manage` e `person.delete`.

## Antes de publicar: telefones antigos fora da regra nova
A migração 071 classifica os telefones existentes só pelo formato, e a 072 completa com o DDD 73 os números de 8 ou 9 dígitos sem DDD. A API exige DDD existente, e a ficha reenvia a lista de telefones ao salvar. Um telefone que ainda ficar fora da regra (DDD inexistente, tamanho diferente) faz o salvamento da ficha ser recusado até alguém corrigi-lo. Depois de aplicar a 072, conte quantos restam (deve dar 0):

```sql
SELECT COUNT(*) FROM law_person_phones
WHERE phone_number NOT LIKE '+%' AND (category IS NULL OR SUBSTRING(phone_number, 1, 2) NOT IN ('11','12','13','14','15','16','17','18','19','21','22','24','27','28','31','32','33','34','35','37','38','41','42','43','44','45','46','47','48','49','51','53','54','55','61','62','63','64','65','66','67','68','69','71','73','74','75','77','79','81','82','83','84','85','86','87','88','89','91','92','93','94','95','96','97','98','99'));
```

## Regras de idade no vínculo com o processo
Réu pessoa física com data de nascimento precisa ser maior de 18 anos. Sem a data no cadastro, o vínculo como réu é liberado. Vítima menor de 18 anos marca "Criança/adolescente" no processo e a prioridade não sai. Processos com vítima menor já vinculada antes desta versão não ganham a prioridade sozinhos: ela passa a valer quando o vínculo é refeito ou a data de nascimento é editada.

## Passo a passo da publicação no Law DEV
Os comandos assumem o desenho documentado em `deploy/law-dev/README.md`.

1. No GitHub, abra Actions, escolha "Fokus Law — deploy DEV", clique em "Run workflow" e deixe `ref` como `develop` (ou a branch do PR, para testar antes do merge). O fluxo testa, monta o pacote, aplica as migrações 071 e 072, troca a versão ativa, reinicia o PM2 e confere a saúde.
2. Confira a migração aplicada: `mysql -h127.0.0.1 -ufokus_migr -p fokus_dev -e "SELECT migration_name FROM law_schema_migrations WHERE migration_name >= '071' ORDER BY 1"`
3. Confira a saúde: `curl -s http://127.0.0.1:3401/health`
4. Percorra o roteiro `docs/testing/contatos-homologacao.md`.

Voltar atrás: a versão anterior continua em `releases/`. A migração só acrescentou colunas e uma tabela, então basta trocar o link `current` e reiniciar.
