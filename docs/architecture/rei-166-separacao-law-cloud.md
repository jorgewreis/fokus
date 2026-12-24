# REI-166 — plano de separação do domínio Law e do Cloud

**Estado:** plano de execução por gates; destino de repositório confirmado como `jorgewreis/fokus` por Jorge em 20/12/2026; a extração comercial ainda não começou.
**Base auditada:** `develop` em `d918d6a0` (20/12/2026).
**Objetivo:** fazer do Cloud o proprietário dos serviços comuns da plataforma e do Law o proprietário dos dados e operações jurídicas, com contratos explícitos e releases independentes.

## Decisão de escopo

Este plano separa três contextos que usam o nome Law. Eles não são o mesmo aplicativo e não podem ser movidos juntos por conveniência:

| Contexto | Evidência no checkout | Papel e tratamento nesta REI |
| --- | --- | --- |
| Law Advocacia comercial embutido no Cloud | `apps/cloud/routes/web.php` (`/portal/fokus-law*`), `routes/api.php` (`/api/law/*`), controllers e services `Law*`, migrations `law_*`, jobs e recursos do portal | É o domínio a extrair. Cloud deve conservar identidade, empresas, vínculos, catálogo, assinatura, cobrança, entitlements e backoffice comum. |
| Piloto institucional Law modular | `apps/law-web`, `apps/law-api`, `packages/contracts`, OIDC do Cloud e projeções de lotação | Aplicação paralela e isolada, definida pelo ADR-0002. Seus contratos existentes servem de evidência de integração, mas não provam o contrato comercial nem substituem a extração. |
| Scaffold institucional Laravel legado | `apps/law`, com CI próprio, e ADR-0002 | Fora do destino comercial. Não mover, apagar, conectar a banco, nem reutilizar por inferência. |

O manifesto `apps/cloud/fokus-project.json` descreve a responsabilidade-alvo do Cloud e não é prova de que o código operacional Law já saiu. O guia `apps/cloud/docs/03-architecture/repository-boundaries.md` também descreve a fronteira-alvo. A diferença entre esses documentos e a árvore atual deve permanecer explícita até os gates de extração passarem.

## Fronteira de domínio

| Cloud continua proprietário | Law passa a ser proprietário |
| --- | --- |
| Conta, identidade e autenticação da plataforma | Unidade/escritório jurídico e configuração operacional |
| Empresa, vínculos comerciais e catálogo de produtos | Contatos, processos, partes, tarefas, audiências e demais registros jurídicos |
| Assinatura, billing, plano e direito de acesso ao produto | Papéis jurídicos, permissões, sigilo, políticas e auditoria jurídica |
| Administração da plataforma e backoffice comercial | Busca, importação/exportação, compartilhamento, integrações jurídicas e jobs de domínio |
| Emissão de claims mínimos de identidade/acesso e revogação comercial | Aplicação server-side de autorização por organização/unidade e confirmação de revogação jurídica |

O identificador da empresa ou vínculo pode atravessar o contrato como referência opaca. Cloud não consulta nem grava tabelas internas do Law; Law não decide plano ou cobrança. Métricas comerciais só podem atravessar como agregados sem conteúdo jurídico. Dados de contatos, processos, nomes de partes, conteúdo de auditoria, documento, movimento judicial e cargas de integração não entram em payloads, logs ou métricas do Cloud.

## Inventário técnico do Cloud

Esta lista é uma linha de base estática para decompor o trabalho. Antes de cada extração, atualizar os caminhos e o inventário com `rg`/testes na revisão de base da etapa.

Na revisão `d918d6a0`, uma contagem preliminar por nome encontrou 14 controllers `Law*`, 15 services `Law*`, 2 jobs `SyncLaw*`, 42 migrations contendo `law` no nome, 15 testes PHP cujo nome contém `Law`, 9 assets de portal e 51 arquivos em `resources/products/law/`. A contagem é um limite de busca, não uma atribuição automática: inclui interfaces Cloud, integração institucional, módulo comercial e variantes jurídicas distintas. Cada item precisa de classificação funcional/owner.

| Superfície | Evidência já identificada | Destino lógico |
| --- | --- | --- |
| Shell e páginas do portal | `apps/cloud/routes/web.php`, páginas `/portal/fokus-law*`, `public/portal/assets/fokus-law-*`, `resources/products/law/` | Casca de acesso e faturamento fica no Cloud; navegação operacional e UI do Law vai ao Law. |
| API HTTP | `apps/cloud/routes/api.php`; `LawContactController`, `LawCaseController` e controllers `Law*` em `apps/cloud/app/Http/Controllers/Api` | Rotas de identidade/empresa/assinatura/acesso ficam Cloud. CRUD, relatórios e integrações jurídicas vão Law. |
| Serviços | `apps/cloud/app/Services/Law*`, projeções, medidores, imports e transferências | Classificar método por método. A projeção de vínculo/acesso pode ficar Cloud como adaptador; regra e persistência jurídica passam Law. |
| Persistência e migrations | `apps/cloud/database/migrations/*law*`; tabelas de contato, caso, tarefa, audiência, setor e suporte | Novas migrations operacionais pertencem ao Law. Histórico de migrations não é apagado nem renumerado. Mudanças de schema só em etapas de expansão/contração compatíveis. |
| Jobs, eventos e integrações externas | `apps/cloud/app/Jobs/*Law*`, jobs `SyncLaw*`, notificações, DataJud/DJEN e rotinas de uso | Jobs com dados/decisões jurídicas passam ao runtime Law. Cobrança e provisionamento permanecem Cloud. |
| Autorização | `LawAuthorizationService`, policies e capabilities `law.*` | Cloud conserva autorização comercial ao produto; Law resolve permissão jurídica e escopo da unidade. O contrato transporta identidade e entitlements, nunca uma decisão detalhada de sigilo. |
| Testes e operação | `apps/cloud/tests/Feature/*Law*`, workflows Cloud, `apps/law-api/test/*` | Cobertura de cada produto segue seu CI. Contrato compartilhado tem testes de consumidor/produtor sintéticos e teste de isolamento por produto. |

### Dependências transversais que precisam de adaptador

- `LawContactController` usa autorização, auditoria, medição de uso, subscription access, transferências, numeração e serviços de processo. Os serviços jurídicos migram; identidade da conta, direito ao plano e billing permanecem no Cloud e precisam ser substituídos por APIs/portas versionadas.
- `LawCaseController` e os jobs `SyncLawCaseDatajud`/`SyncLawCaseDjen` carregam regras, dados e integrações do domínio; mover juntos após mapear tabelas, segredos, filas, scheduling, logs e política de sigilo.
- `LawSubscriptionController`, `LawCompanyProfileController`, `LawShellController`, `LawUnitProjection`, `LawSupportRevocation` e alguns fluxos de lotação fazem ponte com Cloud comum. Não mover como um grupo só: manter no Cloud a assinatura/empresa, identidade e projeção/adaptador mínimo; remover apenas conteúdo jurídico do payload.
- `LawHearingController` e operações relacionadas a Audiências não integram a oferta Advocacia Essencial conforme `apps/cloud/docs/04-products/fokus-law-advocacia-status.md`; `Expedições` também não é Advocacia. Variantes do setor público e APIs compartilhadas precisam de owner separado. A lista final de tabelas/rotas a extrair deve seguir produto/variante, não o prefixo `law_`.

Os nomes de rota não resolvem propriedade. Ex.: perfil de empresa pode ser Cloud; assinatura é Cloud e métricas do Law precisam ser agregadas; seletores de unidade podem exigir o contrato com Law. Cada rota será classificada pela leitura e escrita real de dados, side effects, autorização e transação.

## Contratos existentes e lacunas

Há contrato funcional para o piloto institucional: OIDC Cloud→Law, sessão própria do Law e `POST /internal/unit-projections` com assinatura, timestamp, nonce e prevenção de replay. `apps/cloud/tests/Feature/LawPermissionsTest.php` cobre vínculo de lotação, assinatura, indisponibilidade e projeção; `apps/law-api/test/unit-projection.test.ts`, `role-parity.test.ts` e os testes de sessão cobrem o consumidor. Isso é contrato do piloto institucional, não API versionada da aplicação comercial.

`packages/contracts` hoje contém contratos de domínio usados pelo `law-api`/`law-web` (papéis, módulos, processos, tarefas, expedições etc.). Isso não torna as rotas Laravel do Cloud consumidores desse pacote. Não declarar a REI aceita com base apenas nesse pacote.

O primeiro gate técnico deve definir um **contrato comercial Cloud↔Law v1** em fonte versionada e usada pelo produtor e consumidor. O contrato deve cobrir, no mínimo:

1. `subject` estável da conta, referência opaca da empresa/vínculo, produto `law`, entitlement e estado/validade necessários à entrada;
2. origem, audiência, versão, autenticação servidor-servidor, proteção contra replay e rotação compatível de chaves;
3. ativação, suspensão, revogação e reativação, inclusive falha parcial e confirmação do Law;
4. schema fechado, tamanho/limites, idempotência, timeouts, retries, códigos de erro, observabilidade sem payload jurídico e política de descontinuação;
5. comportamento do Law diante de Cloud indisponível e do Cloud diante de Law indisponível, preservando acesso de outras empresas e produtos.

Não escolher transporte/armazenamento, não assumir que o contrato institucional serve ao SaaS comercial e não publicar schema como v1 até o repositório de destino e a revisão operacional oficial serem confirmados.

## Etapas de implementação e gates

Cada etapa termina com o checkout completo descrito abaixo. A próxima etapa começa somente quando o resultado e a evidência forem registrados na issue/PR. Uma etapa pode gerar PR próprio; não concentrar extração e cutover em um só PR.

### E0 — inventário, proveniência e destino dentro do monorepo

**Entrega:** inventário executável de telas, rotas, controllers, services, migrations, tabelas, jobs, filas, eventos, integrações, arquivos e testes. Registrar `jorgewreis/fokus` como repositório destino. Identificar revisão comercial que precisa ser preservada e decidir o diretório/aplicação no monorepo com base em stack, dados e release.

**Recomendação de destino técnico:** criar `apps/law-advocacia/` como uma aplicação Laravel própria no monorepo, preservando o runtime atual reconstruído e ciclos independentes de build/deploy, em vez de anexar módulos comerciais a `apps/law-api`/`apps/law-web` (piloto institucional modular) ou reutilizar `apps/law` (scaffold institucional legado). O caminho é proposta reversível derivada da fronteira atual, não uma árvore já criada. Antes de mover arquivos, ensaiar dependências, histórico, CI e deploy; não copiar scaffold por conveniência.

**Gate:** repositório destino confirmado; `apps/law` institucional explicitamente excluído; inventário com proprietário e dependências por item; revisão comercial de origem identificada. O documento `apps/cloud/docs/04-products/fokus-law-advocacia-status.md` descreve a reconstrução local como baseada em `26daac7c27d246eaef64bb3f0e59499376993f8f` e registra que o candidato `aa81c3c` não foi recuperado integralmente. Isso é evidência de estado local, não prova da revisão atualmente servida. O corte continua bloqueado até reconciliação da proveniência/revisão.

### E1 — contrato comercial e fronteira de acesso

**Entrega:** contrato v1 fechado em schema/type versionado e adaptadores Cloud/Law; decisões de identidade, vínculo, entitlement, revogação e compatibilidade.

**Checkout:** contrato válido e com campos mínimos; produtor e consumidor passam testes de contrato; requests sem assinatura/identidade válidas falham; nonce repetido falha; entitlement ausente, expirado e revogado falha fechado; concessão em empresa A não abre empresa B; falha do Law não libera conteúdo nem afeta outros produtos; logs não contêm payload jurídico.

### E2 — fatia sintética, leitura limitada

**Entrega:** primeira tela/consulta Law servida pelo destino decidido, com fixtures sintéticas em pelo menos duas empresas, sem escrita nem efeitos laterais. Não migrar a listagem atual inteira por padrão: compartilhamentos, detalhe com atividade e busca podem vazar além da propriedade esperada. Definir explicitamente a página/campos permitidos.

**Checkout:** matriz manual + unitário/integração/contrato/E2E aplicável; A só lê A, B só lê B, pessoa sem vínculo não lê nenhuma, paginação vazia e limites funcionam; perfil de suporte vê diagnóstico e estado comercial, sem registros jurídicos; desktop/móvel e estados loading/empty/error; comparação do resultado do sistema antigo com fixture sintética; nenhuma chamada ou gravação no banco do outro domínio.

### E3 — gravações e efeitos transacionais

**Entrega:** migração de fluxos de escrita em grupos pequenos. Primeiro separar operações que hoje combinam dados comerciais e jurídicos na mesma transação, especialmente `LawContactController::importCommit`, medição de quota, criação de contato e auditoria. Projetar idempotência, concorrência, compensação e fila/outbox se a decisão de arquitetura exigir.

**Checkout:** criação/edição/exclusão e importação repetida são previsíveis; quota concorrente não excede limite; rollback/retry não duplica linhas; auditoria tem antes/depois sem conteúdo vedado; CSRF e policies negam chamadas não autorizadas; falha após cada fronteira transacional não perde nem confirma silenciosamente a operação; A não altera B.

### E4 — módulos jurídicos e jobs, por produto/variante

**Entrega:** mover por domínio e ordem de dependência: contatos e cadastro; casos/processos e partes; tarefas/fluxos apenas onde pertencem à oferta comercial liberada; compartilhamento; relatórios; consultas externas; suporte técnico do domínio. Cada módulo leva rotas, UI, migrations futuras, jobs, autorização, eventos, templates, monitoramento e testes que lhe pertencem. Audiências/Expedições e variantes do setor público só entram após classificação e issue/produto owner próprios; não são incluídas automaticamente em Law Advocacia.

**Checkout por módulo:** jornadas de leitura e escrita; autorização positiva/negativa por papel e escopo; sigilo/tenancy; jobs e retries idempotentes; DataJud/DJEN em sandbox ou doubles; regressões de consumidor; nenhuma exposição cruzada; performance e limite de payload conforme requisito registrado.

### E5 — dados: ensaio sintético, estratégia expand/contract e reconciliação

**Entrega:** matriz de entidades/campos, chave de propriedade, contagem, referência, campos cifrados, retenção, anexos, auditoria e deduplicação; scripts apenas para fixtures; comparação de origem/destino em base sintética; plano operacional reversível e critérios de corte. Compatibilidade aditiva mantém release anterior e nova release funcionando sobre o schema expandido.

**Checkout:** migrar banco sintético vazio e sintético preenchido; checar contagens por tenant, chaves/órfãos, checksums de campos permitidos, anexos, índices, constraints, idempotência e ordem; executar retorno de código após expansão; provar restauração/rollback em ambiente isolado. Nenhum dado real é copiado ou usado nesta issue. Qualquer transformação de produção exige plano, autorização e gate separados.

### E6 — troca de tráfego e rollback controlado

**Entrega:** ativação gradual por organização de teste, métricas de erro/latência sem dados jurídicos, runbook, donos, janela, critérios de pausar e retorno. Manter a aplicação antiga e a nova sem escritas simultâneas ambíguas. A troca em produção não faz parte desta issue.

**Gate:** aceite funcional e segurança em ambiente autorizado; logs/alertas; revogação confirmada; rollback repetido sem ressuscitar vínculos já revogados; toda mudança de DNS/runtime/cutover autorizada em issue própria.

### E7 — retirar superfícies do Cloud e independência de release

**Entrega:** só depois de prova de zero consumidores: retirar rotas e páginas operacionais, classes/jobs, referências de deploy e migrations futuras do Cloud; manter dados/histórico conforme política aprovada e sem `down()` destrutivo. Manifests e fronteiras refletem a execução observada.

**Checkout:** busca estática sem referências operacionais remanescentes (allowlist explícita para integração comum e histórico documental); testes Cloud e Law; build/deploy isolados em ambientes sintéticos; contract matrix; smoke de login/acesso e revogação; prova de que uma release Cloud não promove código ou schema Law e vice-versa. Remoção de dados/tabelas não está autorizada.

## Checkout completo obrigatório ao fim de cada etapa

Anexar ao PR o relatório com **etapa/commit**, comandos exatos, ambiente e fixture usados, resultado, evidências (logs/screenshot/trace sem dados pessoais), defeitos e retestes. O responsável da homologação segue estes blocos:

1. **Diff e rastreabilidade:** critérios da etapa ligados a arquivos e testes; revisão de autorização e limites; nenhuma alteração não relacionada.
2. **Automação:** unitários do domínio, integração com DB/fila quando aplicável, teste de contrato produtor/consumidor e E2E das jornadas afetadas. Rodar suites inteiras do Cloud e Law antes de corte, sem reduzir teste para mascarar falha.
3. **Tenancy e autorização:** ao menos empresas/unidades A e B, usuário sem vínculo, papel sem capacidade, vínculo ativo/expirado/revogado, acesso direto à API e eventual sessão/cache existente.
4. **Falhas e repetição:** timeout, 5xx, retry, replay, duplicidade, concorrência, indisponibilidade de dependência, erro a meio de transação e recuperação/rollback.
5. **Dados e migrações:** esquema recém-criado, upgrade com fixtures, compatibilidade N/N-1, contagens/reconciliação, integridade referencial e restauração. Sem dados reais.
6. **UX/contrato operacional:** estados carregando/vazio/erro/sucesso, teclado/responsividade se interface mudar; logs, métricas e alertas sem conteúdo jurídico; runbook e suporte.
7. **Evidência e decisão:** aprovação/bloqueio por critério, link dos jobs/artefatos no PR e checkpoint da issue Linear. Uma etapa só passa sem falhas críticas abertas e com falhas menores atribuídas.

## Rollback e compatibilidade

- Preferir alterações aditivas e leitores/escritores compatíveis; remover interfaces somente após o período de coexistência e prova de zero consumidores.
- Antes de cada lote, capturar em ambiente sintético schema, fixtures, contagens e versão; manter a release anterior utilizável no schema expandido.
- Em falha de integração, negar acesso novo, manter indisponibilidade explícita e não simular sucesso. Não reativar vínculo revogado ao reverter aplicação.
- A reversão de código não desfaz automaticamente mensagens/jobs já entregues ou escritas confirmadas. Operações precisam de idempotência e compensação definida por domínio.
- Sem dual write independente antes de resolver consistência. Sem leitura ou gravação cross-database como solução de transição.
- Qualquer cópia/transformação de dados reais, corte de tráfego, alteração de produção ou remoção destrutiva permanece em plano e autorização próprios.

## Matriz de evidências e estado desta execução

| Critério REI-166 | Estado comprovado agora | Evidência / próxima prova |
| --- | --- | --- |
| Cloud contém apenas contratos comuns | Alvo documental; ainda não verdadeiro no código | Inventário acima; remoção só em E7 |
| Operações jurídicas ficam no Law | Parcial: piloto modular já contém módulos próprios; Law Advocacia comercial segue no Laravel Cloud | E0 confirma fonte/destino; E2–E7 extraem em lotes |
| Contrato Cloud↔Law versionado + isolamento | Contratos institucionais e testes existem; contrato comercial ainda não | Criar e consumir v1 em E1; testes de A/B e revogação |
| Compatibilidade, rollback e verificação sem dados reais | Definidos neste plano | Executar em testes sintéticos E3–E6; anexar resultados por PR |
| Fronteiras e manifest refletem implementado | Manifest Cloud descreve corretamente o alvo, mas não o estado material completo | Não afirmar conclusão; corrigir documentação/manifest após E7 com evidência real |

## Questões que são gates, não suposições

1. Qual revisão do Cloud/Law Advocacia serve atualmente e qual é sua correspondência com o candidato local `26daac7`? A documentação local registra a lacuna `aa81c3c`; ela não comprova publicação nem uso.
2. Confirmar se a aplicação comercial independente `apps/law-advocacia/` é compatível com o histórico e o processo de release recuperados; ela não pode compartilhar implicitamente sessão, banco, filas ou segredos com `apps/law-web`/`apps/law-api` nem `apps/law`.
3. Qual fluxo de identidade, empresa/vínculo e assinatura do produto comercial é vigente e qual revisão do Cloud é referência para preservar compatibilidade?
4. Quais campos/fluxos constituem a primeira fatia comercial e qual retenção de tabelas antigas será exigida depois da retirada das rotas?

Fontes decisórias: [ADR-0002](../adr/0002-fokus-vara-pilot-parallel-architecture.md), [REI-503](rei-503-workspace-boundaries.md), [REI-505](rei-505-identity-session-contract.md), [REI-506](rei-506-tenant-scope.md), [reconciliação do Law on demand](law-on-demand-repository-reconciliation.md), [fronteiras do Cloud](../../apps/cloud/docs/03-architecture/repository-boundaries.md), [PRD FOKUS-VARA no Notion](https://app.notion.com/p/42a6af4c5109817f9e1ec9822189965e), [inventário Q47](https://app.notion.com/p/4206af4c510981b38d43e26f25fb2812).
