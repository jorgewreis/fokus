# Carga inicial da Vara (REI-693)

Roteiro para colocar no Fokus Law, antes do primeiro uso real, o que a 1ª Vara Crime precisa no primeiro dia: a lotação das pessoas com seus perfis, os setores Cartório e Gabinete com responsável e suplente, os modelos de tarefa e de expedição, e os processos em andamento, cada um com a consulta ao DataJud pedida.

Não há migração automática do sistema legado (ADR-0002). A carga é controlada: um arquivo JSON montado a partir da planilha da Vara, um script versionado (`apps/law-api/scripts/initial-load.ts`), um ensaio que não grava nada, a execução e um relatório.

Decisões do Jorge que valem aqui: o primeiro uso real cobre todo o Cartório e todo o Gabinete; todos os processos em andamento entram; cada setor tem responsável e suplente; os modelos da Vara ficam configurados. A partir da data de entrada, o Law é a fonte oficial das novas tarefas e expedições. O legado guarda só o que já existia, sem sincronização.

## 1. O que o script faz, em ordem

1. Confere a organização e a unidade. Se não existirem ou estiverem suspensas, para sem gravar nada. Para também se o arquivo trouxer prioridade de uma competência que a unidade não usa: a gestão a importa antes, em Sistema, Unidade. Ele não cria unidade: isso é do `provision-member.sh` (seção 8 do README).
2. Cria a lotação técnica `system/initial-load`, suspensa e sem papel. Ela só existe para assinar a auditoria (a chave estrangeira de `law_audit_events` exige ator lotado). Não entra no sistema, não aparece em Membros e não lê nada.
3. Pessoas: lotação ativa e perfis na unidade.
4. Espaços de trabalho e o catálogo de tarefas padrão de cada um (o mesmo do `POST /workspaces/<id>/task-catalog/initialize`).
5. Setores, com responsável, suplente e fila.
6. Modelos de tarefa, com prazo, pontuação e piso de prioridade.
7. Modelos de expedição.
8. Processos pelo número CNJ e, quando informado, o setor onde cada um está hoje.
9. Fila do DataJud para cada processo sem sigilo. Processo com sigilo (grau 1 a 5) é cadastrado, mas nunca vai à fila, como em `CourtConsultationService.request`. Se o processo já existia, vale o maior grau entre o banco e o arquivo: basta um dos dois dizer sigilo para o número não sair. A carga só enfileira: quem consulta é o worker da API, com a credencial do ambiente.

Quem grava são os serviços do domínio (`SectorService`, `TaskCatalogService`, `TaskModelService`, `ExpeditionService`, `ProcessService.createOrReuse`, `SectorMoveService`, `CourtConsultationService`), com a auditoria de cada um. SQL direto só onde não há serviço: lotação e perfis (a rota de perfis exige um administrador logado; a gravação segue a projeção do Cloud e o `provision-member.sh`) e o espaço de trabalho (como o `seed-work-space.sh`).

Rodar de novo o mesmo arquivo não grava nada: o que já está igual é mantido, sem nova linha de auditoria. O script nunca apaga e não reativa nada que esteja arquivado.

**A carga semeia; depois dela, a tela é a dona.** O que já existe nunca é sobrescrito pelo arquivo, nem quando o arquivo muda, nem quando alguém mudou pela tela depois da primeira carga:

- processo já cadastrado: sigilo, classe e réu ficam como estão (a correção é feita pela tela, com auditoria própria);
- setor do processo: o do arquivo só vale para processo cadastrado nesta execução ou ainda sem movimentação registrada. Processo que já foi movido fica onde está; rodar o arquivo de novo não desfaz a movimentação;
- setor já preenchido (com responsável, suplente ou fila): responsável, suplente, fila e cargo ficam como estão. Só um setor vazio, como o Cartório e o Gabinete criados ao abrir a tela de setores, recebe o que veio do arquivo;
- modelo de tarefa ou de expedição que já existe: fica como está, e a carga não publica versão nova.

Nesses casos o registro conta como "mantido" e o relatório traz um aviso com o código (seção 6). Para mudar o que já existe, use a tela. Vale também para os **perfis** das pessoas: quem já tem perfil na unidade fica com o que está no banco, mesmo que o arquivo diga outra coisa (aviso `profiles_differ_kept`). Rodar a carga de novo nunca desfaz uma troca de perfil feita pela chefia. Quem não está no arquivo não é tocado.

## 2. Preparar o arquivo a partir da planilha

O formato completo, com os limites de cada campo, está em `apps/law-api/src/initial-load-input.ts`. O exemplo `apps/law-api/scripts/initial-load.example.json` tem só dados sintéticos e serve de molde.

O arquivo real tem dados pessoais (nomes, réus). Monte-o fora do repositório, numa pasta só sua (modo 700), e apague-o depois da carga. Nunca o versione nem o envie por chat.

Topo do arquivo:

| Campo | Valor |
|---|---|
| `version` | `1` |
| `issuer` | emissor do Cloud do ambiente: `https://dev.fokuscloud.com.br` no DEV, `https://www.fokuscloud.com.br` em produção |
| `organizationId`, `unitId` | `tjba` e `1vcrime-ilheus` |

Uma linha da planilha vira um item de lista:

- **Pessoas** (`members`): `subject` é o identificador da conta no Fokus Cloud (o id `USR...`), nunca o CPF nem o id do site antigo. Para achá-lo, a mesma consulta do `provision-member.sh`, no banco do Cloud: `SELECT id FROM users WHERE LOWER(email) = '<e-mail>' AND status = 'ativa'`. Quem ainda não tem conta ativa fica de fora até ter. `profiles` são os perfis na unidade: `judge` (magistrado), `lead` (chefia), `server` (servidor), `administrator` (gestão do sistema), ou um perfil próprio já cadastrado na tela. Uma pessoa pode ter mais de um, por exemplo `["lead", "administrator"]`. `displayName` é opcional: só aparece até o primeiro login, e nunca troca um nome que já veio do Cloud. O CPF não entra no arquivo: o vínculo é gravado no primeiro login. Os perfis do arquivo só valem para quem ainda não tem nenhum na unidade; quem já tem fica com os seus, e a troca se faz pela tela. Dar perfil de servidor a quem já está em mais de um setor é recusado (`profile_leaves_many_sectors`). Quem está com a lotação ou o papel suspenso na unidade é pulado (`member_suspended`): a carga só reativa com a opção `--reactivate-suspended`, usada de propósito, depois de conferir na planilha que a pessoa volta à Vara.
- **Espaços** (`spaces`): no piloto, um só: `{ "spaceId": "expedicoes-1vcrime-ilheus", "code": "expedicoes", "name": "Expedições" }`.
- **Setores** (`sectors`): `name` ("Cartório", "Gabinete"), `headTitle` (cargo do chefe; ausente mantém o atual), `responsible` e `deputy` (o `subject` de cada um), `queue` (ordem de distribuição). Responsável e suplente têm de ser pessoas diferentes e estar na lista de pessoas ou já lotadas. Servidor atua em um setor só; chefia e magistrado podem estar em vários.
- **Modelos de tarefa** (`taskModels`): `maximumDays` é o prazo em dias, `points` a pontuação (1 a 5), `minimumPriority` o piso: `low` (baixa), `medium` (média), `high` (alta), `urgent` (urgente), `critical` (crítica). Opcionais: `overdueDaysPerLevel` (dias de atraso para subir um nível; padrão 5) e `rules` (alocação: `{ "criterion": "least_loaded", "role": "server" }`, `{ "criterion": "role", "role": "lead" }` ou `{ "criterion": "user", "assigneeSubject": "<subject>" }`).
- **Modelos de expedição** (`expeditionTemplates`): `name`, `tasks` (cada uma com `title`, `dueInDays` e, se não for sempre, `entry`: `optional` ou `conditional`) e `questions` (perguntas de sim ou não usadas pelas tarefas condicionais, em `conditions`).
- **Processos** (`processes`): `cnj` com máscara (`0000000-00.0000.0.00.0000`), `confidentialityLevel` (0 a 5), e opcionais `defendantName`, `className`, `classCode`, `subjectCodes`, `legalPriorities` e `sector` (`Cartório` ou `Gabinete`; sem ele o processo fica no Cartório).

Erros de estrutura (campo desconhecido, tipo errado, valor fora da lista) recusam o arquivo inteiro antes de qualquer acesso ao banco, com o caminho e a regra, por exemplo `processes[12].confidentialityLevel: deve estar entre 0 e 5`. A mensagem nunca repete o valor. Problemas de um registro só (CNJ com dígito errado, pessoa desconhecida, duplicado) pulam aquele registro e entram no relatório.

## 3. Ensaio (`--dry-run`)

O ensaio lê o banco, decide o que criaria, manteria ou atualizaria e imprime as contagens. Não grava nada, nem a lotação técnica.

No servidor, como o usuário do site, com a release atual (o bundle traz `initial-load.mjs` ao lado do `migrate.mjs`):

```bash
cd "$BASE/current/api"
node --env-file="$BASE/shared/api.env" initial-load.mjs --input ~/carga/entrada.json --dry-run --report ~/carga/ensaio.json
```

Localmente, a partir de `apps/law-api`, com as variáveis `LAW_DATABASE_*` de um MySQL descartável:

```bash
npm run initial-load -- --input scripts/initial-load.example.json --dry-run
```

O ensaio não roda as regras que só o serviço confere na hora de gravar, como servidor já presente em outro setor do banco. Essas recusas aparecem na execução, como registros pulados. A carga não tira a administração de ninguém: perfis já existentes são mantidos, inclusive nas lotações antigas que só têm o papel principal. A unidade precisa manter ao menos um administrador ativo, e essa regra vale para todas as trocas feitas depois, pela tela ou pelo Cloud.

Opções do script:

| Opção | Efeito |
|---|---|
| `--input <arquivo.json>` | arquivo de entrada (obrigatório) |
| `--dry-run` | ensaio: lê e decide, não grava nada |
| `--report <arquivo.json>` | onde gravar o relatório (padrão: `initial-load-report-<modo>-<data>.json` na pasta atual), sempre com permissão 600, mesmo se o arquivo já existia |
| `--sample <N>` | registros relidos pelos serviços, por entidade, na verificação (0 a 1000; padrão 5) |
| `--reactivate-suspended` | reativa a lotação e o papel de quem está no arquivo e está suspenso; sem ela, essa pessoa é pulada com `member_suspended` |

## 4. Ensaio no DEV com dados anonimizados

Antes da carga real, rode a execução completa (sem `--dry-run`) no DEV com um arquivo do mesmo tamanho e formato do real, mas anonimizado: nomes trocados por "Servidor 01", réus omitidos ou sintéticos, CNJs sintéticos com dígito válido (a regra está em `cnjFor`, nos testes), e `subject` de contas de teste do Cloud DEV. Confira que:

1. a verificação termina em `OK` e o script sai com código 0;
2. a segunda execução do mesmo arquivo mostra tudo em "mantidos" (nada criado nem atualizado);
3. os pulados são só os esperados.

O mesmo roteiro roda no teste `apps/law-api/test/initial-load.integration.test.ts`, num MySQL isolado.

## 5. Execução real

Com o ensaio limpo e o ok do Jorge, o mesmo comando sem `--dry-run`, no ambiente certo:

```bash
node --env-file="$BASE/shared/api.env" initial-load.mjs --input ~/carga/entrada.json --report ~/carga/carga.json
```

Faça antes o backup do banco (seção 9 do README). Se algo der errado no meio, corrija o arquivo e rode de novo: o que já entrou é mantido, e só o resto é gravado. Em produção, a execução segue o mesmo rito de qualquer mudança: ensaiada no DEV e com o ok explícito do Jorge.

## 6. Ler a verificação e o relatório

O terminal mostra, por entidade, quantos itens o arquivo tem e quantos foram criados, mantidos, atualizados e pulados. A soma das quatro colunas é sempre o total do arquivo.

Depois de gravar, o script verifica:

- **Contagem pelo banco**: cada registro carregado é procurado de novo; "esperado" e "encontrado" têm de ser iguais.
- **Amostra relida pelos serviços**: N registros sorteados por entidade (`--sample`, padrão 5) são lidos pelos mesmos serviços da tela (autorização, setores, modelos, processos, fila do DataJud) e comparados com o arquivo. Processo com sigilo grau 2 a 5 é conferido só no banco: lê-lo pelo serviço registraria acesso a conteúdo sigiloso.

Códigos de saída:

| Código | Significado |
|---|---|
| 0 | carga (ou ensaio) concluída e verificação certa |
| 1 | o arquivo, a unidade ou o banco impediram a carga, ou o ensaio terminou sem conseguir gravar o relatório. Erro do banco no meio da carga também sai com 1: o que já entrou fica, e rodar de novo completa o resto |
| 2 | a carga foi aplicada, mas a verificação encontrou diferença: ver a seção "Verificação" do resumo |
| 3 | a carga **foi aplicada**, mas o relatório não pôde ser gravado (pasta inexistente, sem permissão). O resumo no terminal vale; rode de novo o mesmo arquivo, com um `--report` gravável: nada é duplicado e o relatório sai |

O relatório JSON (`--report`, modo 600) traz as mesmas contagens, a lista de pulados com a posição no arquivo (`processes[17]`) e o código do motivo, os avisos, a verificação e o SHA-256 do arquivo de entrada. Ele não leva nome, CPF, `subject` nem número de processo: para saber qual registro foi pulado, abra o arquivo de entrada na posição indicada. Motivos mais comuns:

| Código | O que fazer |
|---|---|
| `invalid_cnj` | conferir o número na planilha (formato ou dígito verificador) |
| `duplicate` | o mesmo registro aparece duas vezes; vale a primeira |
| `unknown_user` | a pessoa citada não está na lista de pessoas nem lotada; incluí-la ou corrigir o `subject` |
| `unknown_profile` | perfil inexistente na unidade; usar um papel base ou criar o perfil pela tela antes |
| `person_in_another_sector` | servidor em dois setores; deixar em um só ou dar perfil de chefia |
| `confidential_not_queued` | esperado: processo com sigilo não vai ao DataJud |
| `parent_not_loaded` | o registro de que este depende foi pulado; corrigir o de cima |
| `member_suspended` | a pessoa está suspensa na unidade; se ela volta mesmo, rodar com `--reactivate-suspended` |

Avisos (o registro foi mantido como estava no banco):

| Código | O que significa |
|---|---|
| `confidentiality_differs_kept` | o processo já existia com outro grau de sigilo; vale o do banco, e a fila do DataJud usa o maior dos dois. Se o arquivo estiver certo, corrija pela tela |
| `sector_differs_kept` | o setor já está preenchido com outra pessoa, fila ou cargo; vale o da tela |
| `task_model_differs_kept`, `expedition_template_differs_kept` | o modelo já existe com outros termos; vale o da tela, sem versão nova |
| `process_sector_differs_kept` | o processo já foi movido de setor depois da carga; fica onde está |
| `profiles_differ_kept` | a pessoa já tem perfis na unidade, diferentes dos do arquivo; valem os da tela. Para trocar, use a tela de perfis |

## 7. Auditoria

Toda gravação da carga fica em `law_audit_events` com `actor_subject = system/initial-load`: as ações de sempre dos serviços (`process.created`, `work.sector.created`, `process.consultation.requested`...) e as próprias da carga (`authorization.member.initial_load.created` e `.updated`, `work.space.initial_load.created` e `.renamed`). Cada execução que muda algo termina com `unit.initial_load.applied`, cujo `resource_id` é o SHA-256 do arquivo e cujo conteúdo são as contagens. Uma execução sem mudanças não grava nem esse evento.

Processo com sigilo grau 2 a 5 cadastrado pela carga recebe, como em qualquer cadastro feito por administrador, uma inclusão do criador (`system/initial-load`) com prazo de 24 horas. Ela vence sozinha e não dá acesso a ninguém.

## 8. O que fica de fora

- O sistema legado: nada é lido nem sincronizado. Ele guarda só o que já existia.
- Tarefas e expedições em andamento no legado não são recriadas no Law. A partir da data de entrada, as novas nascem no Law.
- O vínculo por CPF, gravado no primeiro login de cada pessoa.
- Perfis próprios da unidade, etapas personalizadas dos modelos de tarefa, substituições de chefia, agenda e ausências: configurados pela tela.
- Pessoas do processo além do nome do réu principal (vítimas, testemunhas, advogados).
- A consulta ao DataJud em si: a carga só enfileira.
