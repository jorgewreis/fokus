# ADR-0002: Arquitetura paralela do piloto FOKUS-VARA

- Status: Aceito
- Responsável pela decisão: Jorge, desenvolvedor
- Data da decisão: 2026-12-02
- Registro neste repositório: 2026-12-03
- Atualizado em: 2026-12-12 (seção "Acesso pelo site da Vara")
- Escopo: arquitetura-alvo e fronteira de repositório do piloto Fokus Law da 1ª Vara Crime de Ilhéus
- Substitui: ADR-0001 quanto à arquitetura-alvo e à fronteira de repositório deste piloto
- Fontes: [PRD canônico FOKUS-VARA no Notion — decisões 1–48](https://app.notion.com/p/42a6af4c5109817f9e1ec9822189965e), [projeto ativo P-REI-25](https://linear.app/reis-developer/project/fokus-2027-fokus-law-primeira-vara-crime-de-ilheus-3eeeb1c6b3ef), [REI-502](https://linear.app/reis-developer/issue/REI-502/vara-reconciliar-adr-notion-linear-e-contratos-da-nova-stack)

## Contexto

O [ADR-0001](0001-fokus-law-greenfield-stack-and-boundaries.md), aceito em 18/11/2026, registrou um MVP sintético em Laravel 13, PHP 8.5 e Blade. Em 23/11, uma decisão documental delimitou o monorepo `jorgewreis/fokus` como repositório do produto comercial e deixou o Fokus Law on-demand da Vara separado.

Em 02/12/2026, o PRD específico do piloto aprovou uma arquitetura paralela e modular, com o novo piloto no monorepo `jorgewreis/fokus`, enquanto o sistema `primeiravaracrime-2026` permanece em operação. O checkout atual contém `apps/law/` com o scaffold Laravel do MVP sintético anterior; a presença desse código não demonstra que ele implementa a nova arquitetura-alvo.

As decisões do PRD são a autoridade para requisitos e escolhas de produto; o Linear registra execução; Git/GitHub registra código e evidências. O projeto ativo é P-REI-25. P-REI-21 está excluído e não é destino de trabalho.

## Opções consideradas

### 1. Manter Laravel como arquitetura-alvo do novo piloto

- **Vantagens:** reaproveita o scaffold atual e reduz a mudança imediata de stack.
- **Desvantagens:** contradiz a arquitetura paralela aprovada em 02/12 e mantém a decisão do MVP sintético anterior como se fosse a decisão atual do piloto.

### 2. Construir o piloto modular no monorepo Fokus com Next.js e Fastify — escolhida

- **Vantagens:** segue as decisões aprovadas para a base compartilhada e a evolução modular do produto; permite desenvolver e testar o piloto em paralelo à operação existente.
- **Desvantagens e riscos:** exige estabelecer contratos entre frontend e API, autenticação e autorização server-side, isolamento por organização/unidade, infraestrutura e processo de publicação próprios; o legado e o piloto terão ciclos de operação distintos durante a transição.

### 3. Criar um repositório exclusivo para o piloto da Vara

- **Vantagens:** separação organizacional explícita e menor ambiguidade inicial sobre o escopo institucional.
- **Desvantagens:** contradiz a decisão aprovada de usar o monorepo Fokus, separa a implementação dos módulos compartilhados e cria outro ponto de integração e manutenção.

## Decisão

O piloto será uma aplicação Fokus Law modular, construída no monorepo `jorgewreis/fokus`, com Next.js, React e TypeScript no frontend, Fastify e TypeScript na API e MySQL na persistência. Componentes compartilhados do Fokus Styles e Atlaskit serão usados seletivamente, conforme as decisões e contratos específicos de cada módulo.

> Nota de 14/12/2026 (REI-777, Etapa 3): os componentes visuais do Atlaskit saíram. Botão, caixa de seleção, janelas, campos, cartões e tabela estão no `@fokus/ui`, e os tokens `--ds-*` e o `@atlaskit/tokens` foram removidos. Do Atlaskit fica só o `@atlaskit/pragmatic-drag-and-drop`, que não desenha nada e serve ao arrastar do Kanban.
>
> Nota de 24/12/2026: o `@atlaskit/pragmatic-drag-and-drop` também saiu. Ele usa o arrastar do navegador, que no tablet define sozinho o tempo de espera; Jorge pediu dois segundos segurando o cartão. O Quadro e os cartões dos painéis usam `apps/law-web/lib/press-hold.ts`.

O piloto terá ambiente e processo de publicação isolados. O sistema legado `primeiravaracrime-2026` continuará operando enquanto a nova aplicação é implementada, testada e homologada. Nenhuma migração automática de código ou dados está incluída nesta decisão. A árvore `apps/law/` deve ser auditada antes de qualquer reutilização ou alteração, conforme a REI-503.

Para o fluxo de integração, a decisão vigente prevê `develop` para integração e validação e `main` para produção, com Pull Requests e verificações automatizadas obrigatórias. A decisão arquitetural não comprova que essas branches, proteções, ambientes ou pipelines já estejam configurados.

O desenvolvimento e a validação inicial usarão dados sintéticos. Uso de dados reais depende da implementação e verificação de autenticação, autorização e isolamento por unidade, além das autorizações aplicáveis. O módulo de Expedições serve ao controle gerencial de registros e cumprimento; não deve elaborar, gerar, emitir, transmitir ou armazenar documentos judiciais.

## Autenticação e segundo fator

A identidade do piloto é a do Fokus Cloud, por OpenID Connect. Em 04/12/2026, decidiu-se que o segundo fator (TOTP) é implementado no próprio Fokus Cloud, como emissor único para o Fokus Law e para o site da 1ª Vara Crime. Não haverá implementação separada de TOTP no módulo nem no legado. As aplicações consumidoras validam as afirmações `acr` e `amr` do token antes de criar sessão, e o vínculo com a conta local se faz pelo CPF, conforme a REI-535. Esta seção substitui a alternativa de TOTP dentro do módulo, registrada em 04/12/2026 antes da decisão final.

## Acesso pelo site da Vara

O módulo de Expedições é acessado a partir do site da 1ª Vara Crime e, desde 05/12/2026 (conforme `deploy/law-dev/README.md`), é exibido num iframe do shell da Vara e publicado em `law.ios1vcrime.com.br`, no mesmo site do shell, de modo que os cookies de sessão (`SameSite=Strict`) são de primeira parte. O módulo só aceita ser emoldurado pelas origens `https` listadas em `LAW_WEB_FRAME_ANCESTORS`; com a lista vazia, responde `frame-ancestors 'none'` e `X-Frame-Options: DENY`. Como o Cloud não pode ser emoldurado, o login abre em página inteira e devolve o usuário por `LAW_WEB_POST_LOGIN_URL`. O item de menu no site da Vara depende de `FOKUS_MODULE_URL`, e desligá-lo é remover a variável.

Isso supera o desenho de 04/12/2026 (navegação de topo e enquadramento sempre proibido). O detalhe, o histórico e os riscos estão em [vara-modulo-embutido.md](../architecture/vara-modulo-embutido.md). Esse registro não comprova que o iframe funcione em Safari, Edge e celular nem que exista publicação em produção: a validação depende da REI-691 e a esteira de produção, da REI-688.

## Consequências

- O ADR-0001 permanece no histórico. Sua escolha Laravel deixa de ser a arquitetura-alvo do piloto, sem apagar os registros históricos de hospedagem, segurança e bootstrap do MVP sintético.
- Os detalhes do ADR-0001 não conflitantes não são automaticamente comprovados nem aplicáveis à nova arquitetura; devem ser reavaliados nas issues pertinentes antes de reutilização.
- A estrutura e os contratos da aplicação nova precisam ser definidos antes da implementação funcional. A REI-503 audita a árvore; as REI-504 a REI-508 tratam de isolamento, identidade, multi-tenancy, permissões e contratos.
- O código Laravel em `apps/law/` não é prova de implementação de Next.js/Fastify e não deve ser movido, apagado ou conectado à operação institucional por inferência.
- Implementar a arquitetura-alvo não autoriza deploy, corte do sistema legado, acesso a dados reais ou alterações em produção. Esses passos dependem dos gates e autorizações próprios.
- A convivência temporária dos sistemas exige controles independentes de dados, identidade, permissões, ambiente e operação; a verificação desses controles permanece pendente de implementação.

## Verificação documental

- A arquitetura, o desenvolvimento paralelo e as fronteiras do piloto foram conferidos contra as decisões 1–3 do PRD FOKUS-VARA, aprovadas em 02/12/2026.
- O uso de decisões incrementais, as branches `develop` e `main` e os Pull Requests obrigatórios foram conferidos contra as decisões 8, 11 e 12 do mesmo PRD.
- O PRD anterior do MVP on-demand e o ADR-0001 foram preservados como histórico; somente a fronteira e a arquitetura-alvo conflitantes foram marcadas como superadas para este piloto.
- Este ADR registra a decisão de arquitetura; não comprova código, ambiente, CI, autorização, segurança, homologação ou publicação.
