# Práticas de engenharia e contratos

## Requisitos e rastreabilidade

- Atribuir identificador estável a requisito funcional e não funcional; descrever contexto, prioridade, origem, critério observável, dependências e evidência esperada.
- Separar necessidade confirmada, hipótese, decisão e solução técnica. Não transformar tecnologias citadas em requisito de produto sem aprovação.
- Relacionar cada requisito com issue, documentação, teste/inspeção e decisão. Requisitos fora de escopo permanecem registrados com justificativa.

## Código e arquitetura

- Manter responsabilidade coesa por módulo/serviço e limites explícitos (SRP). Preferir nomes e fluxos explícitos; evitar abstração sem repetição ou variação que a justifique.
- Validar as regras no servidor e na fronteira do domínio; interface não é controle de acesso.
- Evitar dependência entre domínios via banco ou tabelas internas. Publicar interface interna ou contrato versionado quando a integração entre aplicações for necessária.
- Revisão de código deve apontar comportamento, risco, testabilidade, compatibilidade e critérios de aceite; não impor refatoração sem relação com objetivo.

## Unidade sem valores fixos (REI-836)

O Law atende várias unidades. Fuso, cidade e marca vêm da unidade, nunca do código:

- **Fuso**: `law_units.time_zone` (REI-830), lido por `unitTimeZones(pool)` e `unitZoneOf(db, scope)`. Calendário de dias úteis, código das tarefas, filtros da Auditoria, aviso de consulta ao tribunal e pareamento de movimentos usam o fuso da unidade. Os jobs diários (retrato da Central, registro diário de processos, subida de prioridade, ajuste de prazos) rodam com `BackgroundJobs.dailyInZones`: uma vez por fuso em uso, no horário local pedido, sem recuperar ao subir o servidor.
- **Identidade institucional**: tribunal, comarca, vara, código do órgão no CNJ, logotipo (https) e e-mail vêm do setor no Cloud (`PATCH /api/law/units/{id}`, só o administrador) e chegam ao Law no resumo da unidade (`law_unit_profile`, migração 078). O logotipo só carrega das origens de `LAW_WEB_BRAND_IMAGE_ORIGINS` (lida no build, entra no `img-src` da CSP).
- **Guarda estática**: `apps/law-api/test/unit-scope-guard.test.ts` recusa consulta a tabela `law_*` sem `organization_id` (salvo tabelas globais, fragmentos de escopo nomeados e as rotinas entre unidades listadas com motivo) e recusa `America/Bahia` fora de `unit-time-zone.ts`, deslocamento `-03:00` e o nome da cidade piloto no código do servidor.

## Datas e fuso no Law Web

O Law trabalha no fuso da unidade (padrão `America/Bahia`, UTC-3; a sessão traz o da unidade). Toda conta de dia e toda data mostrada passam por `apps/law-web/lib/dates.ts` (REI-777, etapa 3d), que usa `date-fns` para a conta de calendário e o `Intl` para o fuso:

- **Dia civil** (`AAAA-MM-DD`, como a API e os campos de data usam): `todayInCourt`, `courtDay`, `addDays`, `monthStart`, `daysBetween`, `weekdayOf`, `courtMidnight`.
- **Instante** (momento com hora): `addCalendarDays`, `elapsedDays`, `toCourtLocal` e `fromCourtLocal` para campos `datetime-local`.
- **Exibição**: `formatInCourt`, `formatCourtDate`, `formatCourtMoment`, `formatCourtClock`, `formatCourtDayMonth`, `formatCivilDay` e `relativeDay` (Hoje/Ontem). Saem em pt-BR no fuso da unidade, também na renderização do servidor.

O teste `lib/dates-usage.test.ts` recusa fora desse arquivo as fórmulas que erravam o dia: milissegundos de um dia, `toISOString().slice(0, 10)` (o dia em UTC vira às 21h na Bahia), meia-noite com deslocamento escrito à mão e formatadores sem fuso. Não usar o `TZDate` do `@date-fns/tz`: ele estende `Date`, e o relógio falso do Playwright (que troca o `Date` global) o devolve como um `Date` comum, no fuso do navegador. O Temporal ficou para depois: o Safari ainda não o traz e o polyfill pesaria em toda tela; quando chegar, a troca fica toda em `lib/dates.ts`.

## Política de conteúdo do Law Web

Toda página do Law sai com `Content-Security-Policy` aplicada (`lib/content-policy.ts`, montada no build e completada em `proxy.ts`). Só roda script com o número sorteado para aquela resposta (`nonce`) ou carregado por um deles (`strict-dynamic`).

- Script em linha novo precisa do número: `nonce={incoming.get('x-nonce') ?? undefined}`, como no `layout.tsx`. Sem ele, o navegador o bloqueia. Evento em atributo (`onclick="..."`) e `eval` nunca rodam.
- Origem nova (API, imagem, quadro) entra pela variável de build do ambiente, e não no código. Serviço de fora exige decisão antes.
- O número pede página dinâmica; o `headers()` do layout raiz garante isso. Página estática nova (`○` no build) sairia sem script.
- O `matcher` do `proxy.ts` só deixa de fora os arquivos do build. Não excluir por extensão: `/processos/qualquer.js` é página.
- Estilo em linha continua permitido, porque as telas gravam medidas e cores em `style`.

## Leituras da API no Law Web

Toda leitura da API no `law-web` passa pelo TanStack Query (REI-777, etapa 3b), com as fábricas de `apps/law-web/lib/law-query.ts`:

- **Leitura:** `useQuery(lawQuery<T>(caminho))`. A chave é o próprio caminho, então duas telas que leem o mesmo caminho dividem a resposta. O estado da tela (carregando, falhou, pronta) sai de `isPending`, `isError` e `data`.
- **Depois de gravar:** a resposta vai para o cache com `getLawQueryClient().setQueryData(lawQueryKey(caminho), valor)`, ou a leitura é refeita com `refetch` ou `invalidateLaw(prefixo)`.
- **Busca digitada:** `useDebouncedValue` (`lib/use-debounced-value.ts`) espera a pessoa parar de digitar, e o valor estável entra na chave da consulta.
- **Guarda:** o ESLint (`no-restricted-syntax` em `eslint.config.mjs`) recusa `useEffect` que chame `lawGet`, `lawSend`, `fetchLaw`, `fetchWorkspaces` ou `fetch`. Escrita sai do evento que pediu a mudança.

## API e webservices

Para cada interface registrar consumidor/produtor, versão, autenticação e autorização, dados, schema, validação, erros, idempotência, timeouts, limites, retries, logs permitidos e política de descontinuação. Testes de contrato devem verificar compatibilidade producer/consumer com exemplos seguros e sintéticos.

## PDF gerado pelo Law

Todo PDF começa com o cabeçalho da unidade (Jorge, 27/12/2026): tribunal; vara “da comarca de” comarca; endereço; telefone e e-mail, uma linha para cada, antes do conteúdo. Use `readLetterhead` e `drawLetterhead` (`apps/law-api/src/pdf-letterhead.ts`). Não use `doc.table` do PDFKit: ele corta o fim do texto de algumas células sem avisar. A tabela é desenhada como em `control-report-pdf.ts`.

## Papéis, capacidades e escopo por setor (REI-838)

- **Vocabulário único**: papéis do Law, correspondência com os perfis do Cloud, permissões padrão de cada papel e o mapa das capacidades `law.*` do Cloud ficam em `@fokus/contracts` (`LAW_ROLE_CATALOG`, `LAW_CLOUD_ROLE_MAP`, `LAW_CLOUD_CAPABILITY_MAP`). A API e a tela de perfis leem dali, sem lista própria.
- **Magistrada é exclusiva do Law** (decisão registrada em 16/12/2026): o administrador da unidade atribui o perfil no Law; a projeção do Cloud não o concede. `viewer` do Cloud segue sem acesso ao Law.
- **Paridade**: `apps/law-api/test/role-parity.test.ts` lê o `ROLE_MAP` de `LawUnitProjection.php`, os perfis padrão de `LawAuthorizationService.php` e as capacidades das migrações do Cloud. Perfil ou capacidade nova de um lado sem correspondência no outro falha o teste. Ao criar uma capacidade no Cloud, registrar em `LAW_CLOUD_CAPABILITY_MAP` (`null` quando é só do portal).
- **Travas como metadado**: `LAW_PERMISSION_LOCKS` descreve, por permissão, os papéis que podem tê-la, a permissão que ela exige junto, se pode ser delegada (`nonDelegable`) e os papéis que sempre a têm. A resolução da autorização, a gravação de perfis, os ajustes por setor e a matriz de perfis aplicam a mesma tabela.
- **Escopo por setor**: `law_user_sector_permission_overrides` (migração 079) guarda concessões e restrições de uma pessoa em um setor. Rotas com `config.sectorScoped` resolvem a permissão com os ajustes daquele setor, então o concedido no setor A não vale no B. Permissão com trava não se concede por setor; restringir sempre pode. Toda troca gera `authorization.member.sector_permissions.changed` na auditoria, com o antes e o depois.

## Auditoria central (REI-839)

- **Uma função só**: toda gravação em `law_audit_events` passa por `recordAudit` (`apps/law-api/src/audit-log.ts`). `test/audit-log.test.ts` falha se outro arquivo gravar na tabela. Grave na mesma conexão da transação da mudança.
- **Contexto da requisição**: cada evento leva `request_id` (o `reqId` do log da API, para correlacionar com o log, que já redige identificadores), o IP parcial (sem o último octeto do IPv4 e sem os 80 bits finais do IPv6) e o navegador e sistema resumidos. Fora de requisição (jobs), os três ficam nulos.
- **Antes e depois**: passe `before` e `after` e o helper grava em `changes` só os campos que mudaram. Campos de documento, contato, endereço, motivo, observação e segredo saem como `[protegido]`.
- **Tela**: a Auditoria do Sistema cobre todos os assuntos. `test/audit-topics.test.ts` falha se um código de evento novo não cair em exatamente um assunto de `AUDIT_TOPIC_PATTERNS`. Evento sem frase própria recebe uma frase genérica e o antes e depois legível. A exportação CSV leva o request id.
- **Retenção** (`audit-retention.ts`): acesso a sigilo e inclusões, 20 anos. Acessos, perfis e políticas, 10 anos. Processos e pessoas, 10 anos. Tarefas, expedições, agenda e relatórios, 5 anos. Mensagens, 2 anos. Demais eventos, 5 anos. Depois de 400 dias, o job `audit-archive` (todo dia às 03:30 UTC) copia o evento para `law_audit_events_archive` com a categoria e a data de guarda. Arquivar é copiar: as duas tabelas recusam UPDATE e DELETE por gatilho, e nada é apagado. Apagar eventos vencidos exigiria uma migração de contração aprovada.
- **Fora do registro**: login sem unidade não tem autor lotado para a chave estrangeira e segue só no log da aplicação.

## Testes e aceitação

Aplicar pirâmide proporcional ao risco: unitários para regras isoladas; integração para persistência/serviços; contrato para interfaces; ponta a ponta para jornadas essenciais. Acrescentar casos negativos de autorização, tenancy, replay, duplicidade, concorrência, falha de dependência e recuperação conforme o produto.

Manuais de aceitação descrevem pré-condições, perfil e permissões, massa sintética, passos, resultado esperado, evidência, critérios de bloqueio e limpeza. Não usar execução manual como substituto permanente para controles automatizados repetíveis.

## Migrações de banco (law-api)

- Os arquivos ficam em `apps/law-api/database/migrations` e se chamam `NNN_descricao.sql`, com três dígitos. O executor grava o **nome completo** em `law_schema_migrations`.
- **Nunca renomear** uma migração já aplicada: o nome é a chave, e renomear faria o banco aplicá-la de novo.
- Antes de abrir o PR, conferir o último número em `develop` e usar o próximo livre. Duas branches paralelas que escolhem o mesmo número só se descobrem na hora do merge, então reconferir depois de atualizar a branch.
- Os prefixos 010, 014 e 038 aparecem duas vezes por motivo histórico. Nenhum prefixo novo pode repetir: `apps/law-api/test/migration-names.test.ts` falha se isso acontecer.
- **Só expansão** (REI-844): a partir da 078, nenhuma migração remove, renomeia ou redefine tabela, coluna, índice ou gatilho. A reversão (`rollback_to`) troca só o código, e a release anterior precisa continuar funcionando sobre o banco novo. A contração vem numa migração própria, depois que nenhuma release em uso depende do que sai, com a linha `-- contrato: <motivo>`. O mesmo teste recusa DDL destrutiva sem essa marca.
- **Snapshot do schema** (REI-844): `apps/law-api/database/schema.snapshot.txt` descreve o schema que um banco vazio atinge com todas as migrações (tabelas, colunas, índices, chaves estrangeiras, checks e gatilhos, uma linha por objeto). A integração com MySQL da CI migra do zero e falha se o schema divergir; na falha, o texto gerado sai inteiro no log entre `=== BEGIN GENERATED SCHEMA SNAPSHOT ===` e `=== END ... ===`. Toda migração nova vem com o snapshot atualizado no mesmo PR (`npm run db:snapshot --workspace @fokus/law-api -- --write` num banco recém-migrado).
- **Catálogos do Sistema**: papéis, tipos de evento da Agenda e tipos de aviso são definidos no código e no schema (`authorization.ts`, os `ENUM` de `063_unit_agenda.sql`, `messages.ts`), não em linhas de banco; por isso não há seed global. Os dados próprios de uma unidade nova (lotações, setores, espaços, catálogo de tarefas) entram pela carga inicial idempotente (`npm run initial-load`), já coberta pela integração.

## Ciclo de vida das branches

- Toda branch criada tem destino: depois do merge do PR ou do deploy, ela é removida (local, GitHub e worktree) ou integrada a `develop` ou `main`, conforme o caso. A tarefa não está concluída antes disso.
- Não deixar arquivos sem commit ao encerrar um trabalho: commitar na branch da tarefa ou descartar de forma consciente.
- Recursos Docker criados por testes ou provas são removidos ao fim da execução.
- A limpeza diária confere o que sobrou. `npm run clean:env` apenas relata; `npm run clean:env -- --apply` remove. No Windows, `scripts/maintenance/register-daily-cleanup.ps1 -Repository <caminho>` agenda a execução à 1h, com registros em `%LOCALAPPDATA%\fokus-maintenance\logs`.
- A automação remove somente o que não perde nada: branches com PR mesclado em `develop` ou `main` ou já contidas nelas, worktrees limpos dessas branches, sobras dos testes em contêineres, redes e volumes com prefixo de teste. Alterações sem commit, commits não integrados, volumes que podem guardar dados e recursos de outros sistemas são apenas listados para decisão.

## Git e releases

- Estratégia padrão proposta: branch curta, PR pequeno, CI obrigatório e `main` integrável continuamente; nenhum branch de longa duração sem razão registrada.
- Cada produto e biblioteca tem versão/artefato rastreável, changelog e fluxo independente de promoção e rollback.
- Proteções, credenciais, checks, release e deploy devem ser conferidos no estado real antes de depender deles. Este documento não habilita promoção ou deploy.

## Central de avisos (REI-840)

- **Sino no shell.** `GET /notices` devolve os avisos do sistema da pessoa e o total de avisos de tarefas não lidos de todos os espaços (`tasksUnread`, nulo para quem não lê tarefas). O sino fica no topo de toda tela, fora dos módulos, e some na sessão de suporte.
- **Eventos de domínio.** Quem muda algo que outra pessoa precisa saber chama `emit(connection, evento)` de `src/domain-events.ts`, na mesma transação da mudança. Produtores atuais: convite ou cadastro (avisa os administradores da unidade), mudança de perfis ou de permissões por setor (avisa a pessoa), prazo levado ao dia útil pelo calendário (avisa o responsável pela tarefa) e consulta ao tribunal que esgotou as tentativas (avisa quem pediu). A chave `dedupeKey` impede aviso repetido.
- **Sigilo.** O aviso guarda só um título genérico, sem nome de parte nem conteúdo de processo. Aviso ligado a processo traz o `process_id` e só aparece no sino, ou sai num canal, para quem lê aquele processo no momento da leitura ou do envio (`readableNotices`, com `canReadProcessInScope`).
- **Preferências.** `GET|PUT /me/notice-preferences`: tipo × canal × frequência (`immediate`, `digest`, `off`). Sem linha gravada vale o padrão do contrato: e-mail em resumo, Telegram e WhatsApp na hora. Avisos de tarefas não têm `immediate`.
- **Envio.** O job `notice-immediate` roda a cada 5 minutos (`LAW_NOTICE_INTERVAL_MS`). O job `notice-digest` roda às 07:00 do fuso de cada unidade e manda o resumo dos avisos do sistema e os avisos de tarefas de cada espaço (o que antes só saía por `POST .../notifications/dispatch`, que continua existindo). Os dois usam a fila idempotente de `law_message_deliveries` e só enviam a contatos verificados. Sem canal configurado, nada sai.
- **Contato de e-mail.** `/me/notice-contact` (`src/notice-contact.ts`): vale o e-mail do cadastro no Cloud, trazido no token a cada entrada; quem prefere outro o informa, e ele só vale depois do código enviado a ele. O pedido em andamento vem do servidor, para a tela continuar de onde parou quando a página recarrega. Regras em `apps/law-api/MENSAGERIA.md`.
- **Teste.** `POST /notices/test` grava um aviso de teste para a própria pessoa, para conferir o sino e os canais.

## Motor de prazos (REI-841)

- **Uma contagem, duas regras.** `countDeadline(calendar, start, days, rule)` (`src/unit-calendar.ts`, também exportado por `src/deadline-engine.ts`, com a classe `DeadlineEngine` que carrega a Agenda da unidade). `CPP_798`: dias corridos, com o vencimento que cai em dia sem prazo levado ao próximo dia em que corre (CPP, art. 798, § 3º). Continua sendo o padrão. `CPC_219`: só os dias em que o prazo corre, sem o dia do começo (CPC, arts. 219 e 224). Vencimento em dia de expediente reduzido vai ao dia seguinte (art. 224, § 1º). O vencimento mantém a hora do relógio da unidade.
- **Regra por tipo de prazo.** O modelo de tarefa escolhe a regra (`deadlineRule`, coluna `law_task_model_versions.deadline_rule`, padrão `CPP_798`). A tarefa criada com prazo em dias guarda a origem da contagem (`deadline_rule`, `deadline_started_at`, `deadline_days`). Prazo marcado à mão apaga a origem.
- **Contagem conforme a competência.** `COMPETENCE` existe só no modelo de tarefa (`LAW_TASK_DEADLINE_RULES`) e é o padrão da tela para modelo novo; os modelos anteriores guardam a regra que tinham, e a API sem o campo continua a gravar `CPP_798`. `processDeadlineRule` (`src/process-competence.ts`) a troca pela regra do processo na criação da expedição, da tarefa avulsa ou da tarefa incluída: `law_work_items` e `law_expedition_plan_tasks` guardam sempre a regra concreta. Corrigir a competência do processo não muda o que já foi aberto. Processo sem competência usa a regra comum às da unidade ou, se elas divergem, dias corridos, que vencem antes.
- **Prazo em dobro** (Jorge, 31/12/2026). A marca é do modelo de tarefa (`defense_term` ou `public_term`, nunca as duas) e vai para a tarefa (`deadline_defense`, `deadline_public`); a dobra não é gravada. `processTermDoubling` diz quais prazos o processo dobra: o da defesa, com Defensor público entre as pessoas; o do ente público e do Ministério Público, quando a competência tem `doubleTermForPublicEntity` (cível, Família e Fazenda). Sem competência definida, vale o simples. `doubledTerm` leva à tela o motivo. Prazo próprio fixado em lei fica sem marca.
- **Suspensão é dado.** `law_unit_calendar_events.suspends_deadlines` grava a decisão do tribunal para o evento. Nulo vale o padrão do contrato (`lawEventSuspendsDeadlines`): expediente integral suspende, meio expediente não. `UnitCalendar.isBusinessDay` (expediente, para a distribuição) e `isDeadlineDay` (prazo) são perguntas separadas. A suspensão de 20/12 a 20/01 (CPC, art. 220; CPP, art. 798-A) não é automática: depende do evento registrado na Agenda da unidade (Jorge, 30/12/2026).
- **Recesso e dias corridos** (Jorge, 30/12/2026, 14:19). O evento do tipo `recess` que suspende prazos interrompe também a contagem `CPP_798`; os outros tipos só adiam o vencimento. O catálogo sugere dois eventos: 20/12 a 06/01, sem expediente, e 07 a 20/01, com `coverage: 'half'` e `suspendsDeadlines: true`, que continuam dias úteis para a distribuição. O processo que corre no recesso (`processRunsInRecess`, a mesma regra de `lawRecessReason` no contrato) usa `calendar.withoutRecess()`: réu preso nele, violência doméstica, classe 1268 ou `law_processes.runs_in_recess`, a decisão do juiz (migração 116). A exceção é do CPP: não alcança a competência de dias úteis (CPC, art. 220). Quem muda uma dessas condições chama `recountProcessDeadlines` depois de soltar a conexão; a unificação de pessoas fica para a rotina diária. Toda tarefa criada com prazo em dias guarda a origem da contagem, inclusive a de expedição sem modelo de tarefa.
- **Recálculo.** Quando a Agenda muda (criar, alterar ou excluir evento) e todo dia às 00:05 do fuso da unidade, o `DeadlineAdjuster` reconta pela regra as tarefas abertas com origem e leva ao próximo dia em que o prazo corre as demais. Cada mudança é auditada como `work.task.updated`, com `reason: unit_calendar`, e avisa o responsável (`deadline_adjusted`). A mudança da Agenda também avisa os administradores (`calendar_changed`).
- **Feriados nacionais.** O catálogo (`lawNationalHolidays`, fixos e móveis pela Páscoa) mora no contrato. A API o serve em `GET /agenda/holiday-catalog?year=AAAA` e a tela da Agenda usa o mesmo código. A importação para a unidade continua com revisão humana: o recesso e os pontos facultativos dependem do regimento do tribunal.

## Processos ligados

- **Copiar ou mover** (`process-links.ts`, `process-family.ts`, tabela `law_process_links`; Jorge, 31/12/2026). O que é retrato de uma fase é copiado: vínculo da pessoa e crime. O que é um fato em curso muda de `process_id`: prisão (`law_person_custodies`, com os eventos e as revisões, que apontam para ela) e registro ativo de lista (`ControlListService.follow`, com linha no histórico). Copiar esses dois contaria a mesma prisão duas vezes. A prioridade de réu preso não é copiada: `reconcileCustodyPriorities` a refaz.
- **Prescrição num processo só.** Ao copiar a imputação, a de origem é encerrada com `other_process`. No desmembramento ela é movida inteira, com os marcos.
- **Tipo da ligação.** `linkKindsFor` lê a classe dos dois processos: protetiva em qualquer ponta é `support`; da fase posterior, nada (422 `process_link_order`); na mesma fase ou sem classe, o pedido escolhe, e o servidor confere. `severance` nasce só do desmembramento, que pode repetir o par para levar outro réu; trazer dados entre os dois é recusado (`process_link_severed`), assim como o que fecharia um círculo.
- **Uma transação.** O cadastro do processo novo, a subida do sigilo (`createOrReuseIn`, `updateIn`) e a ligação gravam juntos. Travas: pessoas em ordem, depois os dois processos em ordem; a conferência se repete com eles travados.
- **Sigilo.** `familyOf` para no processo que o perfil não abre, e ele vai à tela sem número, classe, situação nem pessoas. Origem e destino precisam ser legíveis para trazer dados, e o sigilo do destino sobe antes de os dados chegarem. O histórico do registro de lista que mudou de processo não cita números. A revisão aberta confere o processo atual da prisão ou do registro (`opens`, em `control-reviews.ts`), que pode não ser o da tarefa.

## Competências da unidade

- **Um módulo, vários complementos.** `LAW_COMPETENCES`, no contrato, diz o que cada competência traz (recursos, listas, papéis, prioridades e contagem de prazo). O que nenhuma cita é do modelo genérico. `lawCompetenceOffers` responde se um item está à disposição da unidade.
- **Situação na unidade** (`unit-competences.ts`): `law_unit_competences` guarda `active` ou `removed`; a remoção não apaga a linha. `GET /unit/competences`, com `process.read`, devolve o catálogo inteiro. A migração 110 deu `criminal` a toda unidade que já existia.
- **Importar e remover** (`unit.competences.manage`, só administração, chefia e magistrada, sem delegação): `GET /unit/competences/:code/impact` é a prévia; `POST .../import` e `.../remove` gravam sob `lockOrganizationUnit`, com auditoria, e repetir não grava. Competência `soon` recusa a importação (409 `competence_unavailable`).
- **Remover só muda a oferta ao trabalho novo.** Lista, expedição, documento e imputação existentes não são tocados. `prescription` diz à tela `offered`, `kept` (há imputação antiga) ou `none`; o servidor recusa imputação em processo que não tem nenhuma (409 `competence_not_active`).
- **Sigilo e concorrência.** `prescription` conta só os processos que a pessoa pode ver, e a prévia de quem não lê todos os graus é igual com ou sem imputação. A imputação nova pega `law_units ... FOR SHARE` antes de ler a competência, para esperar a remoção em andamento.
- **Sugestão de modelo** (`LAW_TEMPLATE_SUGGESTIONS`, em `packages/contracts/src/template-suggestions.js`): mora no contrato e nada é gravado ao importar. Tem uma etapa do rito (`LAW_TEMPLATE_STAGES`), que agrupa a tela, e uma nota com os artigos, conferidos no texto do Planalto. Tarefa nova reaproveita, sempre que possível, um nome já usado no catálogo, porque a unidade cadastra cada nome uma vez. A tela Modelos mostra as das competências em uso que ainda não viraram rascunho (`content.suggestion`) nem modelo (`law_expedition_templates.suggestion_key`, inclusive arquivado), e que a unidade não tinha antes com o mesmo nome ou com um dos nomes em `covers` (`lawSuggestionCovered`). As tarefas são citadas pelo nome: a unidade cadastra a que faltar pelo próprio construtor. Competência nova só passa a `available` com as sugestões dela e a base legal conferida em `note`.
- **A tela é permissiva.** `useUnitCompetences` sem resposta mostra tudo: esconder um prazo por falha de leitura seria pior que mostrar algo a mais.
- **Competência do processo** (`process-competence.ts`, coluna `law_processes.competence_code`): com uma em uso, é ela; com mais de uma, `lawCompetenceForClass` sugere pela classe do CNJ e pelas superiores; a classe cível comum vai à única competência cível em uso; nula é "a definir". A definida não muda com a classe nem com a importação, e só a primeira competência importada preenche as nulas. Todo `INSERT` em `law_processes` informa o valor, porque o padrão da coluna (`criminal`) existe só para os processos anteriores à migração 111. Regra por processo usa `lawProcessOffers`, no servidor e na tela.
- **Nome do papel vem da classe, não da competência** (Jorge, 29/12/2026). O vínculo grava a posição (`defendant`, `victim`…), e as regras de prisão, idade e prescrição dependem só dela. `lawRoleLabelsForClass` dá o nome pela classe do CNJ e pelas superiores, e `roleLabelsOf` (`process-class.ts`) resolve no servidor, que tem a tabela. Tela ou documento que mostre o papel de um processo usa `roleLabels` ou `roleLabel`; `LAW_PROCESS_PERSON_ROLE_LABELS` fica para totais que misturam processos. No inquérito, `indicted_on` no vínculo troca Investigado por Indiciado (`lawRoleLabel`); só a classe com `indicted` em `LAW_CLASS_ROLE_LABELS` aceita o registro.
- **Matéria do processo** (`processMatter`, `lawProcessMatter`; Jorge, 30/12/2026): criminal ou cível, pela raiz da classe (268 ou 2) e, sem ela, pela competência; na dúvida, criminal. Decide os papéis de vínculo novo (`LAW_MATTER_ROLES`, conferidos no servidor com 422 `role_not_offered`) e se valem as regras próprias do crime: réu maior de idade, adicional Réus, prisão nova e prioridade de réu preso. A terceira matéria, `youth` (31/12/2026), é a do ato infracional (classe 547 fora das seções 1385 e 15195, que são cíveis): papéis do crime, sem idade mínima, prisão nem adicional Réus. O vínculo já gravado com papel que a matéria não oferece continua. Na relação em PDF, o autor ocupa a coluna da vítima, que muda de nome só na unidade toda cível (`lawControlReportColumnLabels`).
- **Júri e Execução Penal** (Jorge, 30/12/2026) são competências próprias, somáveis à criminal. As classes 282 e 385 as sugerem, e o processo criminal sem classe mais próxima vai à vara criminal ou, na falta dela, ao Júri. Sugestão que serve a mais de uma competência cita todas em `competences`, sem repetir o texto. A execução não oferece `processos.prescricao`: o cálculo é o da pretensão punitiva.
- **Unidade nova começa sem competência**; quem a cria no banco avisa a gestão para importar. A base fictícia dos testes já traz `criminal`.

## Alertas de processos

- **Prazos** (`alert-limits.ts`): o catálogo e os padrões são `LAW_ALERT_LIMITS`, no contrato; a unidade grava em `law_unit_alert_limits` só o que difere do padrão. `GET/PUT /unit/alert-limits`, com `process.alerts.manage` (travada em Chefia e Magistrada). Prazo novo entra no catálogo, sem migração.
- **Processos parados** (`idle-processes.ts`): cálculo na leitura, sem rotina nem coluna derivada, sobre `law_court_consultations.result_entries` e `law_process_judicial_acts` (ato registrado à mão). Ato do juiz é o código abaixo de Decisão (3), Despacho (11009) ou Julgamento (193) na tabela de movimentos do CNJ; o título só decide quando não há código conhecido. Suspensão (25) e levantamento (14974) valem até o próximo andamento que os desfaça, e não só como último andamento. A situação escolhida pela unidade prevalece.
- **Leitura das leis penais** (`penal-text.ts`, `penal-watch.ts`): as páginas do Planalto vêm em Windows-1252, e a da Lei Maria da Penha em UTF-16 sem marca de ordem dos bytes; `decodePage` reconhece as duas. Só uma leitura roda por vez (`GET_LOCK`), a falha passageira ganha uma segunda tentativa, e o motivo gravado em `law_penal_sources.failure` é texto para a tela, nunca a mensagem crua do erro. Antes de mudar o leitor, rodá-lo sobre cópias atuais das dez páginas: toda pena lida precisa coincidir com a do catálogo.
- **Prescrição** (`prescription.ts`, puro; `charge-records.ts`, leitura; `charges.ts`, gravação e rotas): calculada na leitura sobre `law_process_charges` e `law_process_charge_suspensions`, nunca gravada. Estado `expired` quer dizer "prazo vencido pela conta, conferir"; nenhum texto diz que o crime prescreveu. Falta de dado é `incomplete`. A conferência humana guarda a impressão da conta (`prescriptionFingerprint`) e deixa de valer quando ela muda, não com o passar dos dias. Lista e painel recebem só a pior imputação (`worstPrescription`), sem nome de réu.
- **Catálogo de crimes** (`penal-catalog.ts`): em código, com as redações da pena por início de vigência. Mudou a lei: acrescente a redação nova, sem apagar a antiga, atualize `PENAL_CATALOG_CHECKED_ON` e confira no Planalto. Só entra pena lida na fonte. O código do dispositivo é gravado nos processos e não pode ser renomeado.
- **Acompanhamento das leis** (`penal-watch.ts`, `penal-text.ts`, `penal-overrides.ts`): leitura diária às 08:10 UTC, de todo o sistema (`law_penal_sources`, `law_penal_changes`); a decisão é da unidade (`law_unit_penal_decisions`). `unitCatalog` junta o catálogo às penas confirmadas; quando uma versão do sistema traz a mesma redação, ela prevalece. Página com menos de 90% dos artigos esperados conta como falha, e não como revogação. Mudança em `PENAL_SOURCES[...].rules` exige alterar o código.
- **Salário mínimo** (`minimum-wage.ts`): valor novo entra no fim da lista, todo ano, para o dia-multa.
- O filtro `idle` do Acervo e as contagens do resumo usam a mesma função (`matchesIdle`), sobre processos já filtrados por `processVisibilitySql`.
- **Avisos de processos parados** (`idle-notices.ts`, rotina diária às 6h45 no fuso da unidade): um aviso por processo só nos três dias seguintes à passagem do limite ou do prazo de referência (`dedupeKey` com processo, faixa e data do ato), e um resumo por semana. Faixa nova de aviso por processo precisa da mesma janela, para a primeira execução não inundar o sino.
- **Prisão sem registro** (`custody-signals.ts`, tabela `law_custody_signal_reviews`; 01/01/2027): compara na leitura os códigos de prisão e de soltura do DataJud com `law_person_custodies`, inclusive as dos processos ligados adiante (`descendantsOf`) e as da origem. Com fase seguinte ativa, o andamento da origem é cobrado nela (`inherited`); o andamento nunca passa a processo de grau menor nem a um de grau 2 em diante (fora do aviso diário), e então cada um responde pelo seu. Só processo criminal; o arquivado só aponta soltura de prisão que ficou nele. Usa o resultado guardado em qualquer estado da consulta (`lastEntries`): reconsulta na fila ou com falha não pode calar o aviso. Registro encerrado por engano não conta. Nada é registrado sozinho: o andamento não diz qual réu. A conferência guarda a chave do andamento (código e data), e o seguinte volta a avisar. `entriesToKeep` preserva a prisão e a soltura mais recentes além dos 200 andamentos. Os avisos (`custody-signal-notices.ts`, 6h48) saem por unidade e por tipo, no máximo um por dia, quando há andamento que não está em `law_custody_signal_notices`.
- **Da decisão ao cumprimento** (`fulfilment-times.ts`; 01/01/2027): calculado na leitura, sem tabela nova, de `law_expedition_movements` (decisão), `law_work_items.created_at` (abertura) e, no fim, o último `complied` vigente (vale o último evento de cada destinatário) ou a entrada na etapa concluída. Dias no fuso da unidade, mediana por modelo e nada com menos de `ANALYTICS_MINIMUM_GROUP_SIZE` casos.
- **Relatório de processos parados** (`idle-report.ts`): `GET /processes/idle-report` monta o PDF com `ProcessListService`, logo com o sigilo de quem pede; não leva nome de parte e registra `process.idle_report.exported` sem dado de processo. As peças comuns de PDF (`drawTable`, `drawFooters`, `printable`) ficam em `control-report-pdf.ts`.

## Pessoa mestre (REI-842)

- **Documento mascarado por padrão.** A ficha, a lista e as respostas de cadastro e edição devolvem o documento mascarado (`masked: true`). O número inteiro só sai por `POST /people/:id/documents/reveal`, que exige `person.document.reveal` (Cloud: `law.contacts.sensitive.view`) e grava `person.document.revealed` na auditoria, com os tipos e sem os números. Na edição, o mascarado volta como chegou e a API mantém o gravado do mesmo tipo e máscara. Um mascarado sem par é recusado.
- **Sigilo da pessoa.** `law_people.confidentiality_level` usa a régua de graus do processo (REI-533). Quem não lê o grau vê o nome e os vínculos, mas não os documentos, os contatos, a edição nem a revelação. Só juiz e chefe marcam ou mudam o sigilo.
- **Procedência por contato.** Endereços, telefones, WhatsApp e e-mails guardam `source`, `informed_by` e `informed_at`. `verified_at` só é gravado pela rota `POST /people/:id/{lista}/:posicao/verify`; o valor mandado pelo cliente é ignorado. Regravar a lista mantém a conferência dos itens que não mudaram, comparados pelo conteúdo. As rotas `POST`, `PUT` e `DELETE /people/:id/{lista}[/:posicao]` mexem num item só.
- **Sinal de duplicata, sem bloqueio.** `GET /people/:id/duplicates` aponta, até 10 resultados:
  - o mesmo nome;
  - o mesmo primeiro e último nome com a mesma data de nascimento;
  - o mesmo final de CPF ou CNPJ junto com o mesmo primeiro nome ou a mesma data.

  O final do documento é comparado por `number_hint`, um HMAC da máscara. A rotina `person-document-hints` preenche, a cada 6 horas e em lotes de 500, as linhas gravadas antes da migração 083.
- **Profissão e etiquetas.** `law_person_labels` guarda o nome, único por unidade e tipo (`profession`, `tag`), e `law_person_label_links` o liga ao contato (`person-labels.ts`). Não há cadastro à parte: o nome nasce ao ser usado. Lista, filtros, sugestões (`GET /people/labels`) e exportação só mostram o que o perfil lê; a unificação leva as que faltavam e o desfazer as devolve.
- **Revisão da unidade.** `GET /people/duplicates` (só `person.merge`) traz os mesmos sinais, par a par, até 50. `law_person_duplicate_dismissals` guarda o par conferido como pessoas diferentes, com o menor id primeiro; ele sai também do aviso da ficha.
- **CPF e CNPJ na busca vão no corpo.** `POST /people/search` compara pelo `tax_id_hmac`. No front, `lib/people-search.ts` escolhe a rota; nunca montar endereço com documento. Quem não lê o grau da pessoa não a recebe, porque o resultado confirmaria de quem é o número.
- **Planilha de contatos** (`people-transfer.ts`): importação e exportação usam as mesmas colunas (`LAW_PEOPLE_TRANSFER_COLUMNS`). A importação cadastra por `PeopleService.create`, linha a linha, e nunca altera quem existe. Coluna nova entra nos dois sentidos e no manual.
- **Unificação manual e reversível.** `POST /people/:id/merge` exige `person.merge` (Cloud: `law.contacts.merge`; só juiz e chefe, sem delegação) e um motivo. A ficha da rota fica. A absorvida passa para ela, numa transação:
  - documentos e contatos que a que fica não tem;
  - processos;
  - vínculos com pessoas jurídicas;
  - órgãos subordinados, com a conferência de ciclo e de 6 níveis.

  Recusa com 409 o que pede decisão humana: CPF ou CNPJ diferentes, papéis diferentes no mesmo processo, lista acima de 10 itens, naturezas diferentes. `law_person_merges.snapshot` guarda as linhas da absorvida para `POST /people/merges/:id/undo` devolvê-la com o mesmo id. A auditoria (`person.merged`, `person.merge.undone`) guarda os ids e as contagens, sem o motivo nem os dados pessoais. A foto contém dados pessoais cifrados como estavam (o documento continua cifrado) e segue a retenção do cadastro de pessoas, não a da auditoria.
- **Convergência para `person_id` (Decisão 25: sem migração agora).** Três campos ainda repetem a pessoa por nome:
  - `law_processes.defendant_name`;
  - `law_process_defendants`, que `process-people.ts` junta só pelo nome;
  - `law_expedition_recipients.name`.

  O plano é:
  1. acrescentar `person_id` anulável nas três tabelas (expand), preenchido quando a tela vincular a pessoa do cadastro;
  2. ler pelo `person_id` quando houver e pelo nome no restante;
  3. preencher o legado por conferência manual, sem casar só pelo nome;
  4. quando não houver linha sem `person_id`, tornar o nome derivado (contract), numa release própria.

  A unificação passa a mover esses vínculos assim que o passo 1 existir.

## Ficha 360 e integrações (REI-843)

- **Registro de painéis.** A ficha do processo (`apps/law-web/app/processes/process-detail.tsx`) não conhece nenhum painel:
  lê `processPanelsFor(item, permissões)` de `process-panel-registry.ts`. Cada painel declara `{ id, label, order, permission?,
  minConfidentiality?, preload?, Component }`. O núcleo registra Dados, Pessoas e Tarefas em `process-panels.tsx` (ordens 10, 20 e
  30); um módulo novo registra o seu no próprio arquivo, com ordem a partir de 100, e importa esse arquivo uma vez na interface.
  Registrar de novo pelo mesmo id troca o painel. O registro não tem JSX, para os testes o importarem. `registeredProcessPanels()`
  devolve todos os painéis sem filtrar (REI-864); a página Painéis da ficha (`/sistema/paineis`, `profiles.read`, fora do menu) lista a aba,
  quem a vê (pelo rótulo da permissão) e o sigilo mínimo para quem administra os perfis.
- **Página própria.** `/processos/[cnj]` tem capa com classe, assuntos, setor (desde quando e por qual origem), situação, sigilo e
  última consulta, e as abas do registro. `/processos/acervo/[cnj]` redireciona para ela; o card do Acervo tem o link.
- **Nova consulta periódica.** Em produção o worker de consultas vem ligado (`LAW_COURT_WORKER_INTERVAL_MS`, padrão 60000; `0`
  desliga). De hora em hora o job `court-refresh` devolve à fila até 200 consultas de processos ativos cuja última resposta tem
  mais de `LAW_COURT_REFRESH_HOURS` horas (padrão 24; `0` desliga só a nova consulta). Processo ativo é sem sigilo e sem situação
  manual de arquivado ou baixado. A gravação só pega consulta concluída ou esgotada, então não disputa com pedido manual na fila;
  o worker drena 10 por ciclo, o mesmo teto de concorrência do REI-828.
- **Sistema › Integrações.** `GET /unit/integrations` (permissão `unit.policies.manage`) mostra a fila por fonte, as causas das
  falhas, as consultas esgotadas, a política em vigor e o estado de cada tabela da TPU. `POST /unit/integrations/consultations/retry`
  devolve as esgotadas à fila de uma vez, com o administrador como solicitante (o aviso de falha do REI-840 passa a chegar a ele)
  e registro `integration.consultations.retried` na auditoria.
- **TPU com histórico.** Cada sincronização grava uma linha em `law_cnj_sync_runs` (início, fim, situação, itens, desativados,
  versão da tabela, erro). O erro guardado é só a causa (HTTP, tempo esgotado, rede), sem endereço nem corpo da resposta. Item que
  saiu da fonte fica inativo com `removed_at`; volta a ativo se reaparecer. Se a fonte trouxer menos da metade da tabela, nada é
  desativado: a resposta é tratada como truncada. A falha da TPU aparece na tela, mas não gera aviso (limitação conhecida).
- **Processo com sigilo não é consultado fora.** Decisão registrada: grau de sigilo acima de 0 nunca é enviado ao DataJud nem ao
  DJEN, nem pela nova consulta nem pelo reprocessamento em lote. A tela mostra quantos processos ficam fora. Consultar processo
  sigiloso exige um conector autenticado ao tribunal (MNI/PJe), a tratar em subissue própria do REI-843.

## Ciclo de vida de acesso (REI-845)

O Cloud decide quem tem acesso e até quando; o Law aplica.

- **Vínculo e validade (E1).** Cada lotação no Cloud (`law_unit_memberships`) tem um tipo de vínculo (`App\Support\LawBondTypes`, a mesma lista de `LAW_BOND_TYPES` em `packages/contracts`, conferida por teste) e uma data de término. Os tipos temporários (estagiário, residente, cedido, voluntário, terceirizado) exigem a data. O setor pode mudar isso por tipo em `law_unit_bond_policies`. `law:expire-memberships` roda de hora em hora: suspende as lotações vencidas, registra a suspensão na auditoria e projeta a mudança no Law. A data é comparada no fuso mais a oeste do país (`services.law_api.expiry_time_zone`, padrão `America/Rio_Branco`), para que o último dia já tenha terminado em qualquer unidade.
- **Último administrador.** A rotina nunca suspende o último administrador ativo do setor. O acesso continua, a administração da empresa recebe um e-mail por dia e a lotação vai ao Law sem data de término, para o Law também não cortar. Quando surge outro administrador, a próxima execução suspende normalmente. As lotações que vencem hoje ou amanhã são projetadas de novo a cada hora: assim a proteção chega antes do corte, e a data volta para quem deixou de ser o último administrador.
- **Reativação.** Reativar uma lotação vencida exige uma data de término nova (`PUT /api/portal/users/{id}/law-access` com `status: ativo` e `valid_until`).
- **No Law (E2).** A projeção (`/internal/unit-projections`) passou a levar `bond_type` e `valid_until`, ambos assinados. A chamada antiga, sem esses campos, continua válida. O Law grava `access_ends_at_ms` (meia-noite do dia seguinte, no fuso da unidade). A sessão e a escolha de unidade no login recusam lotações vencidas, e suspensão ou troca de perfil apagam as sessões abertas (`session-end.ts`). Ordem de publicação: Law antes do Cloud. Se o Cloud for antes, `php artisan law:project-memberships` refaz as projeções recusadas, como na REI-791.
- **Avisos (E3).** `access-expiry-notices` (6h30, no fuso de cada unidade) avisa a pessoa e os administradores aos 30, 7 e 1 dia do término, e os administradores no dia seguinte ao vencimento. Os títulos não levam nomes. Quem está protegido como último administrador vai ao Law sem data e por isso não recebe esses avisos no Law; o aviso, nesse caso, é o e-mail do Cloud.
- **Revisão semestral (E4).** `law:access-reviews` (diário) abre, no primeiro dia em que roda em cada semestre, uma campanha por setor com um item por lotação ativa e prazo de 15 dias. A administração confirma, altera o perfil ou revoga (suspende) cada acesso. Perfis elevados (administrador e chefia) não revisam o próprio acesso. Vencido o prazo, a campanha passa a `escalada` e a administração da empresa é avisada. Ninguém perde o acesso por falta de decisão. A API fica em `/api/portal/law-access-reviews` e exporta CSV. A tela do portal para a revisão ainda não foi feita.
- **Sessões (E5).** A pessoa vê as próprias sessões em **Minhas sessões** (navegador, sistema, IP mascarado e último uso) e pode encerrar qualquer uma, menos a atual, ou todas as outras. O IP completo fica só no evento `auth.session.opened` da auditoria. O administrador da unidade encerra as sessões de alguém em Sistema › Usuários, com motivo obrigatório; a pessoa recebe um aviso. A migração 086 tira a chave única que limitava cada pessoa a uma sessão.
- **Limite de requisições (E6).** Os contadores do login e o limite global ficam no MySQL do Law (`law_rate_limit_buckets`, janela fixa alinhada ao relógio, upsert único com `LAST_INSERT_ID`), então várias instâncias da law-api dividem o mesmo contador. A chave é guardada em hash. Se o banco falhar, o limite global deixa a requisição passar (`skipOnError`) e o do login recusa. `rate-limit-prune` limpa as janelas vencidas a cada 10 minutos.
