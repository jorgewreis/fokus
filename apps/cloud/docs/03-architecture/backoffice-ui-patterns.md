# Padrões de interface do Backoffice

O Backoffice usa o Fokus Styles `3.0.0` (faixa `^3.0.0` no `package.json`) como fonte de componentes visuais. O
HTML de cada página deve reutilizar a anatomia abaixo e alterar apenas conteúdo,
dados, permissões e regras de negócio.

As regras gerais de decisão, fronteira entre repositórios e validação estão em
[Governança visual com Fokus Styles](fokus-styles-ui-governance.md). Os prompts
reutilizáveis ficam em [`docs/prompts`](../prompts/).
O [inventário de CSS](fokus-styles-css-inventory.md) identifica as folhas
ativas do shell, composições compartilhadas e arquivos legados sem carregamento
confirmado.

## Regra de composição

- Componentes reutilizáveis usam classes `fs-*` e utilitários `fs-u-*`.
- Classes `admin-*` são reservadas ao shell exclusivo, a hooks de JavaScript e
  a identificadores semânticos que não definem aparência.
- CSS local não deve redefinir botões, campos, tabelas, cards, badges, alerts,
  paginação ou overlays existentes no Fokus Styles.
- Quando um refinamento combinar primitivas Fokus Styles com uma convenção do
  produto, ele deve ser criado no contrato compartilhado do Fokus Cloud
  (`tools/sync-fokus-styles.mjs`), com nome `fs-*`; não é necessário alterar o
  repositório externo `fokus-styles` para essa composição.
- A referência visual executável está em `/backoffice/componentes`.

## Anatomia de uma página

Use um container oficial, um stack vertical e um cabeçalho de conteúdo. Métricas
ficam em cards; listagens ficam em `fs-datatable`; mensagens usam alert ou toast.

```html
<main class="fs-container-fluid fs-u-p-4">
  <div class="fs-stack fs-stack-gap-3">
    <header class="fs-stack fs-stack-gap-1">
      <span class="fs-u-text-uppercase fs-u-fw-semibold">Contexto</span>
      <h1 class="fs-u-m-0">Título da página</h1>
      <p class="fs-u-color-secondary fs-u-m-0">Descrição operacional.</p>
    </header>

    <section class="fs-row fs-row-cols-4 fs-u-gap-3" aria-label="Resumo">
      <article class="fs-card fs-card-sm"><div class="fs-card-body">Métrica</div></article>
    </section>

    <section class="fs-card">
      <div class="fs-card-header fs-u-d-flex fs-u-justify-content-between fs-u-gap-2">
        <div><h2 class="fs-card-title">Itens cadastrados</h2><p class="fs-card-subtitle">Resumo da operação.</p></div>
        <button class="fs-btn fs-btn-primary" type="button">Novo cadastro</button>
      </div>
      <div class="fs-card-body">Conteúdo da página.</div>
    </section>
  </div>
</main>
```

## Componentes obrigatórios

| Necessidade | API Fokus Styles | Regra |
| --- | --- | --- |
| Botão | `fs-btn` + variante | Nunca usar `submit` ou botão visual local. |
| Campo | `fs-form-label`, `fs-form-control`, `fs-form-select` | Labels devem estar associados aos controles. |
| Card | `fs-card`, `fs-card-header`, `fs-card-body`, `fs-card-footer` | Usar utilitários para espaçamento. |
| Tabela | `fs-datatable` + `fs-table` | Usar `data-fs-sort` quando a coluna for ordenável. |
| Status | `fs-badge` + variante | O texto deve permanecer compreensível sem cor. |
| Mensagem | `fs-alert` ou `fs-toast` | Informar sucesso, erro, vazio e carregamento. |
| Paginação | `fs-pagination`, `fs-page-item`, `fs-page-link` | Preservar nome acessível e página atual. |
| Painel lateral | `fs-offcanvas` | Usar foco contido, Escape e botão de fechamento. |
| Confirmação | `window.BackofficeDialog.confirm` | Ações destrutivas exigem confirmação clara; veja [Diálogos de confirmação](#diálogos-de-confirmação). |

## Composições compartilhadas do Fokus Cloud

Estas classes complementam as primitivas instaladas e ficam no CSS gerado por
`npm run styles:sync`. Páginas devem usá-las antes de criar CSS visual local.

| Necessidade | Composição | Uso |
| --- | --- | --- |
| Cabeçalho de página | `fs-page-layout`, `fs-page-header-display` | Contexto, `h1`, descrição e ação principal. |
| Painel operacional | `fs-card fs-card-panel` | Card com cabeçalho, corpo e rodapé alinhados. |
| Filtros | `fs-filter-form`, `fs-input-group-subtle` | Campos rotulados, grupo de busca e ação. |
| Larguras de conteúdo | `fs-width-100` a `fs-width-900` | Escala completa de 100 em 100 para filtros, formulários e colunas; aplique a mesma classe no cabeçalho e nas células da tabela. |
| Listagem de registros | `fs-table fs-table-records` | Cabeçalho, linhas, separadores e larguras consistentes. |
| Estado fixo | `fs-badge-width-80` | Badge de status com largura de 80px. |
| Ações por ícone | `fs-btn-icon-plain` | Ícones com fundo transparente. |
| Paginação compacta | `fs-pagination fs-pagination-compact` | Botão quadrado e página atual identificada por `is-active`. |

## Listagens e estados

Uma DataTable deve ter `data-fs="datatable"`, filtro opcional com
`data-fs-datatable-filter`, mensagens com `data-fs-datatable-empty`,
`data-fs-datatable-loading` e `data-fs-datatable-error`, e paginação com
`data-fs-datatable-pagination`. Dados vindos de API podem ser inseridos no
`tbody` pelo script da página e atualizados pelo método `refresh()` da instância.

Filtros específicos do domínio permanecem no JavaScript da página; ordenação,
filtragem textual, foco de células e paginação local devem usar a DataTable
oficial quando o conjunto de dados permitir.

## Página de lista

Padrão das listagens do backoffice no visual do Fokus Law (REI-792, etapa 4b),
na paleta carvão e couro. A primeira página migrada é Assinaturas
(`pages/subscriptions.html` e `assets/js/subscriptions-page.js`); a segunda é
Pagamentos (`pages/pagamentos.html` e `assets/js/payments-page.js`), com três
listas (Pagamentos, Reembolsos e Conciliação), uma por endereço; a terceira é Vouchers
(`pages/vouchers.html` e `assets/js/vouchers-page.js`), com várias ações por
linha e o fluxo do arquivo do lote no drawer; a quarta é Empresas
(`pages/companies.html` e `assets/js/companies-page.js`, etapa 4c), que mantém
o foco ao redesenhar a lista e leva os filtros à URL; a quinta é Usuários
(`pages/users.html` e `assets/js/users-page.js`, etapa 4c), que segue Empresas no
foco e devolve o foco à linha também depois do modal do segundo fator, e lista só as
contas das empresas (as da equipe ficam em Administradores); a sexta é Auditoria
(`pages/audit-overview.html`, `audit-activity.html` e `audit-access.html`, com
`assets/js/audit-page.js`, etapa 4c), três páginas de consulta com paginação no servidor,
sem nenhuma ação que altere dados, e a elas se somou Eventos do sistema
(`pages/audit-events.html`, mesmo módulo, modo `events`), que lista só eventos de rotinas
internas e do gateway; a sétima e última é o Catálogo (etapa 4c):
Produtos (`pages/products.html`),
Módulos (`pages/modules.html`), Planos (`pages/subscription-plans.html`) e
Interessados (`pages/product-interests.html`, script legado
`assets/js/product-interests-page.js`). As demais listagens seguem o
mesmo roteiro. As classes ficam em `assets/css/components/list-page.css`,
importado por `components.css`; a página não traz CSS próprio para a anatomia
abaixo. Peças que só uma página tem ficam no CSS da página (`pages/vouchers.css`, `pages/companies.css`, `pages/users.css`, `pages/audit.css`,
`pages/products.css`, `pages/subscription-plans.css`,
carregado pelo `<link data-page-css>` do fragmento), também só com tokens.

Referência no Law (só leitura, nada é importado do React):
`apps/law-web/app/audit/audit-workspace.tsx` e `audit.css`,
`packages/ui/src/data-table.tsx`, `skeleton.tsx`, `kpi.tsx`, `card.tsx` e
`confirm-dialog.tsx`.

### Anatomia

```text
main.backoffice-records-page.backoffice-list-page.container-page.fs-container-fluid
├── header.fs-page-layout.backoffice-list-header
│   ├── .fs-page-header-display   contexto (12px), h1 Bebas 36px, uma linha de descrição (13px)
│   └── ação principal            .fs-btn-primary.backoffice-list-header__action, ícone PNG + texto
├── #<pagina>-message             .fs-alert role="status" (vira toast pelo shell)
├── linha de KPIs                 só se a página já mostra esses números (Assinaturas não mostra;
│                                 a Visão geral da Auditoria mostra cartões de atalho com contagens de 24 horas;
│                                 a Visão geral do Catálogo mantém os três totais que já mostrava)
├── nav.fs-tabs.backoffice-list-tabs  só nas áreas com abas (Cobrança), vazia e com data-area-tabs; o router preenche
└── section.backoffice-list-panel  aria-labelledby no título da lista
    ├── .backoffice-list-panel__head    h2 (tabindex="-1"), subtítulo e contagem (__count, mono)
    ├── form.fs-filter-form.backoffice-list-toolbar  role="search" e aria-label
    │   ├── label.fs-form-label.backoffice-list-field[--search|--date] > span + controle
    │   └── .backoffice-list-toolbar__actions  Filtrar (outline) e Limpar filtros (.backoffice-btn-ghost, hidden sem filtro ativo)
    ├── .fs-table-responsive.fs-datatable.backoffice-data-table[data-fs="datatable"]
    │   ├── table.fs-table.fs-table-records   aria-labelledby no h2
    │   │   ├── thead th[scope="col"]        coluna de ação com rótulo visualmente oculto
    │   │   └── tbody                        th[scope="row"] na coluna principal; td[data-label]
    │   ├── [data-fs-datatable-loading].backoffice-list-skeleton   texto oculto + linhas aria-hidden
    │   ├── [data-fs-datatable-empty].backoffice-list-state        título + orientação
    │   └── [data-fs-datatable-error].backoffice-list-state--error role="alert", mensagem e "Tentar novamente"
    └── .backoffice-list-panel__footer   resumo e paginação compartilhada (backoffice-pagination.js)
```

### Regras

- **Cabeçalho**: título, uma linha de descrição e no máximo uma ação principal.
  O texto de apoio usa `--color-umber-700` (não o cinza `#909090` do Fokus
  Styles, que fica abaixo de 4,5:1 no fundo creme).
- **Filtros**: todo campo tem rótulo visível; a ordem do Tab é a ordem visual
  (busca, selects, datas, Filtrar, Limpar filtros). Campo de data usa
  `backoffice-list-field--date`, mais estreito que um select. Filtrar grava os
  filtros na URL com `history.replaceState`; Limpar filtros só aparece com algum
  filtro ativo, zera campos, URL e página e devolve o foco à busca.
  Pagamentos, Reembolsos e Conciliação também levam à URL a página da lista e o
  registro aberto (`?id=`), e por isso outra tela pode abrir um deles direto.
  Vouchers não levava os filtros à URL e continua assim: filtros na memória, busca com espera de 250ms e os
  selects filtrando ao mudar. Empresas já abria com `?q=` no endereço
  e agora segue Assinaturas: busca e status lidos e gravados na URL. Usuários
  também abria com `?q=` e agora grava a busca na URL; a API só filtra por nome
  ou e-mail, então a barra tem só a busca, e "Limpar filtros" aparece com ela
  preenchida. Em Auditoria, Controle de acessos não levava os filtros à URL e
  continua assim: usuário, status e período ficam na memória da página e só valem
  ao clicar em Filtrar (mudar o select não consulta). Atividade recente não tem
  filtros (a API só pagina), então não tem barra de busca. No Catálogo nenhuma
  página levava os filtros à URL e nenhuma passa a levar: Produtos e Módulos
  filtram na memória enquanto se digita ou se troca o select, Planos ao digitar e
  ao clicar em Filtrar, e Interessados consulta o servidor só ao clicar em
  Filtrar. Em Interessados, o aviso do índice de produtos e "Produtos anteriores"
  e "Mais produtos" ficam numa linha de dica (`.backoffice-list-toolbar__hint`)
  depois das ações, na mesma ordem do Tab.
  Eventos do sistema segue o
  Controle de acessos: origem (Sistema ou Gateway), ação (trecho), "A partir de" e "Até"
  ficam na memória e só valem ao clicar em Filtrar; Limpar filtros devolve o foco à origem.
- **Abas da área**: em Cobrança, `nav.fs-tabs.backoffice-list-tabs` fica entre
  o cabeçalho e o conteúdo e repete as páginas da área no menu, como controle
  segmentado do Law (página aberta preenchida em carvão, texto branco). São
  links com endereço próprio, não abas ARIA: a página aberta tem
  `aria-current="page"`, o Tab passa por todas e abrir em outra guia funciona. O
  fragmento traz só o `<nav data-area-tabs>` vazio; o router o preenche a partir
  do registro, só com o que o perfil pode abrir. Depois do clique, o foco vai
  para a mesma aba na página nova. Elas não rolam (a rolagem cortaria o anel de
  foco): abaixo de 760px ocupam a largura toda e, se faltar espaço, quebram
  linha. Em cores forçadas a aba da página aberta ganha contorno.
- **Números do topo**: `dl.backoffice-metrics` com `div.backoffice-metric`, uma
  coluna no celular, duas no tablet e quatro na tela larga.
- **Tabela**: cabeçalho fixo no rolar da página (`position: sticky` no `th`;
  por isso o painel não usa `overflow: hidden` e a tabela não tem rolagem
  própria), linhas com hover e `:focus-within`, números em JetBrains Mono, a
  coluna principal como `<th scope="row">`. A ação da linha é um botão de
  ícone de 32px com `aria-label` que diz a ação e o registro ("Ver detalhes da
  assinatura de Empresa X") e um PNG do Streamline com `alt=""`; a dica
  (`title`) mostra só a ação. Com mais de uma ação por linha (Vouchers: ver,
  editar, pausar, reativar, arquivar, excluir), a célula é
  `td.backoffice-col--actions` e os botões ficam em `.backoffice-row-actions`,
  lado a lado; no cartão a célula vira o par "Ações" com os botões quebrando
  linha. Depois de uma ação que redesenha a lista, o foco vai para o botão
  equivalente da mesma linha (pausar devolve o foco a Reativar). Carimbos de data e
  hora vão em `td.backoffice-col--number` (JetBrains Mono); fora de uma coluna, como o
  IP e a data e hora no drawer do acesso em Auditoria, o valor leva `.backoffice-mono`. Em Empresas
  qualquer redesenho (ação, filtro, atualização silenciosa depois de uma operação
  anterior) segue a mesma regra: mesma ação da mesma linha, depois a equivalente
  (Suspender e Reativar se alternam), depois "Ver dados"; se a linha saiu da
  lista, o foco vai ao título da lista. Só vale quando o foco estava na lista:
  redesenhar nunca tira o foco da busca, do drawer ou de outro diálogo. Usuários
  segue a mesma regra e também a aplica ao fechar o modal do segundo fator e o
  drawer, cujos gatilhos são botões ocultos: o foco volta ao "Ver detalhes" da linha
  que os abriu, ou ao "Novo usuário". Com uma alteração em andamento o "Novo usuário"
  fica desabilitado, e o foco espera o fim dela para voltar. Ao trocar a busca ou a
  página as linhas antigas saem logo (uma resposta atrasada de outra busca não
  aparece); só a recarga depois de uma alteração mantém as linhas no lugar.
- **Larguras legadas**: células com `fs-width-*` dentro de `.backoffice-data-table`
  ficam com largura automática (a regra fica em `list-page.css`). Uma folha de
  página que não pode mudar (`pages/modules.css`, com versão fixada pelo contrato
  PHP) ainda traz `margin: 0 auto` e `min-width: 1260px` na tabela: a margem é
  zerada por `.backoffice-list-page.backoffice-records-page` e a largura mínima
  já cede à regra `.backoffice-data-table .fs-table`. Usuários mantém
  essas classes porque o contrato de marcação as exige; as colunas
  `backoffice-col--*` continuam mandando.
- **Telas estreitas**: o painel é um contêiner (`container: backoffice-list`).
  Abaixo de 720px de largura do painel as linhas viram cartões: a coluna
  principal e a ação no topo, os demais campos como pares rótulo/valor a partir
  do `data-label` de cada célula; valor com texto de apoio (`strong` +
  `small`) fica todo na coluna do valor. Não há rolagem horizontal.
- **Status**: `fs-badge backoffice-status` com `data-tone` (`success`, `info`,
  `warning`, `danger`; sem tom é neutro). O texto diz o status; o ponto é
  decorativo e em cores forçadas a borda e o ponto usam `CanvasText`.
- **Estados**: carregando mostra o esqueleto (aparece após 120ms e brilha só
  sem `prefers-reduced-motion`; ao recarregar uma lista que já tem linhas, as
  linhas ficam no lugar e o esqueleto não aparece); vazio explica o motivo e o
  próximo passo (com filtro, revisar ou limpar; sem filtro, cadastrar); erro
  é `role="alert"`, mostra a mensagem do servidor e oferece "Tentar novamente",
  que recarrega a lista e devolve o foco ao título da lista. Quando o `tbody`
  precisa continuar visível com a lista vazia (Interessados, cujo contrato de
  bfcache confere a lista visível), o vazio vai numa linha única
  `tr.backoffice-list-state-row` com o mesmo visual. Em Interessados o "Tentar
  novamente" é único e fica no estado de erro (antes ficava na paginação); com o
  foco na paginação, a falha leva o foco a ele, e o sucesso, à página atual.
- **Tabela renderizada pelo servidor**: `data-fs="datatable"` só fica onde a
  página já usava o controlador DataTable (Assinaturas, Vouchers e Empresas). Pagamentos pagina no
  servidor e não ganha o controlador, que criaria uma segunda paginação no
  cliente; os estados `[data-fs-datatable-*]` são ligados pelo script da página.
  Em Auditoria o Controle de acessos já tinha `data-fs="datatable"` e o mantém com
  `data-fs-page-size="1000"`, como Empresas, para não paginar de novo no cliente;
  a Atividade recente não tinha e segue sem. Nas duas, trocar de página tira as
  linhas antigas e mostra o esqueleto; o resumo do rodapé recebe o foco ao paginar
  e anuncia carregamento, resultado e erro.
- **Detalhe e criação**: drawers `fs-offcanvas backoffice-records-drawer
  backoffice-list-drawer` (480px, ou a largura da tela menos 16px). Cabeçalho
  com contexto, título Bebas 28px e descrição; seções em cartões planos com
  título Google Sans 15px; listas `fs-detail-list` em pares rótulo/valor;
  rodapé fixo com a ação do drawer. Ao fechar, o foco volta ao botão da linha.
- **Confirmações**: confirmação sem campos usa `window.BackofficeDialog.confirm`
  (destrutiva com `variant: "danger"`, foco começa no Cancelar e volta ao botão
  que pediu a confirmação). Diálogo com campos continua `fs-modal` e entra no
  contrato `tests/Frontend/backoffice-modal-a11y-contract.cjs`. Em Assinaturas,
  o encerramento imediato passou para `BackofficeDialog.confirm` e pede a
  confirmação a cada envio. Em Pagamentos toda decisão financeira (revisar,
  descartar ou corrigir divergência; aprovar, recusar, executar ou consultar
  reembolso) pede motivo obrigatório: `billing-action-modal` continua `fs-modal`
  e no contrato. Em Vouchers a pausa de voucher de lote e o relatório de
  situação já usavam `BackofficeDialog.confirm` e continuam; arquivar, excluir,
  descartar e revogar pedem motivo em `voucher-action-dialog`, que continua
  `fs-modal` e no contrato. A guarda de saída do arquivo do lote (fechar o
  drawer, trocar de página ou recarregar sem confirmar o arquivo) não mudou.
  Em Empresas, suspender, reativar e remover já usavam `BackofficeDialog.confirm`
  e continuam; o cadastro e a edição seguem no drawer. Em Usuários,
  redefinir o segundo fator aceita um motivo opcional em `user-action-dialog`, que
  continua `fs-modal` e no contrato; o convite segue no drawer, cujo cabeçalho tem "Mais
  ações" e Fechar como botões de ícone de 32px. Auditoria não tem confirmação nem
  diálogo: as três páginas só consultam. O detalhe do acesso é um drawer
  `backoffice-list-drawer` aberto por um gatilho oculto; ao fechar (Esc ou Fechar),
  o foco volta ao "Ver detalhes" da linha. No Catálogo, pausar produto, módulo ou
  plano não tem campo e passou para `BackofficeDialog.confirm` ("Pausar produto?",
  "Pausar módulo?", "Pausar plano?"; Esc ou Voltar não chamam a API). Publicar
  (tipo de atualização), arquivar e excluir com motivo seguem em `fs-modal`
  (`product-action-dialog`, `module-destructive-dialog`, `plan-destructive-dialog`)
  e no contrato; ao cancelar, o foco volta ao botão da linha. Ativar e excluir
  produto e ativar módulo e plano continuam sem confirmação, como antes. O
  detalhe de Interessados continua um painel na página (não é drawer): abrir leva
  o foco ao nome da pessoa e "Fechar" o devolve ao botão da linha. A Visão geral
  não usa `.backoffice-data-table`: as tabelas curtas mantêm o cabeçalho alinhado
  às células em qualquer largura, com rolagem no painel, em vez de cartões.
- **Foco e cor**: anel âmbar de 3px (`--admin-signal`) com contorno carvão de
  1px, porque o âmbar sozinho fica abaixo de 3:1 no branco. O anel segue
  `:focus-visible`: o foco levado pelo clique (o Fechar do drawer aberto com o
  mouse) não ganha o contorno azul do navegador. Só tokens no CSS e no
  JavaScript da página, sem cor literal.

### Cartões de atalho com contagem (Visão geral da Auditoria)

A Visão geral da Auditoria (REI-792) não tem lista: a Central de auditoria mostra um cartão
por página do grupo (Controle de acessos, Atividade recente e Eventos do sistema).

- Cada cartão é um `<a href>` de verdade (`.backoffice-audit-card`, com `data-audit-nav`):
  o clique comum navega pelo router; Ctrl, Shift, botão do meio e "abrir em nova aba"
  seguem o endereço, como no menu. O cartão inteiro é o alvo e recebe o anel âmbar.
- Anatomia: ícone PNG do Streamline (32px, `alt=""`), título, uma linha de descrição e o
  número em JetBrains Mono no formato pt-BR, com a unidade no singular ou no plural
  ("1 ação de administrador", "1.234 acessos"). Controle de acessos tem uma linha de
  apoio com as falhas de login.
- Os números vêm de `GET /api/backoffice/audit/summary` (janela móvel de 24 horas) e a
  central diz isso numa linha ("Os números cobrem as últimas 24 horas."). Número `null`
  (o perfil não pode ver) não mostra número nem zero; a descrição continua.
- Cartão de página que o perfil não pode abrir não aparece, com a mesma regra do menu
  (`router.canAccess` sobre o registro): sem `platform.audit.view_all`, o cartão de
  Eventos do sistema some.
- Estados: carregando mostra esqueleto no lugar dos números (os cartões já funcionam,
  porque a página não espera os números para ficar ativa); erro mostra "—" com
  "indisponível" visualmente oculto em cada número, uma mensagem `role="alert"` e um só
  "Tentar novamente", que recarrega os números e leva o foco ao título da central.

### Migrar outra listagem

1. Trocar a raiz por `backoffice-records-page backoffice-list-page` e montar
   cabeçalho, painel, barra de filtros e tabela como na anatomia acima,
   mantendo os ids que o JavaScript e os testes usam.
2. No script da página: coluna principal em `<th scope="row">`, classes
   `backoffice-col--*` nas células (`--primary`, `--status`, `--number`,
   `--action` ou `--actions`), `backoffice-row-action` no botão da linha, `backoffice-status`
   com `data-tone` no badge, Limpar filtros e Tentar novamente.
3. Confirmações sem campos para `BackofficeDialog.confirm`; retirar do contrato
   de diálogos os `fs-modal` que saírem da página.
4. Subir `ASSET_VERSION` no router e a versão de `main.css`/`components.css`.
5. Teclado: cobrir filtros, tabela, detalhe, ação, confirmação e retorno do
   foco em uma spec do conjunto simulado (modelos:
   `tests/browser/backoffice-subscriptions-keyboard.spec.mjs`; com abas,
   `tests/browser/backoffice-payments-keyboard.spec.mjs`; com várias ações
   por linha e confirmação sem campo, `tests/browser/backoffice-vouchers-keyboard.spec.mjs`;
   com foco preservado depois de redesenhar, `tests/browser/backoffice-companies-keyboard.spec.mjs`;
   com confirmação por modal com motivo, `tests/browser/backoffice-users-keyboard.spec.mjs`;
   só consulta, com paginação no servidor e drawer de detalhe, `tests/browser/backoffice-audit-keyboard.spec.mjs`,
   que também cobre Eventos do sistema e os cartões da Visão geral;
   várias páginas de um mesmo grupo, com gatilho oculto e script legado,
   `tests/browser/backoffice-catalog-keyboard.spec.mjs`).
6. Linhas de base visuais só no contêiner Linux do Playwright, com
   `--update-snapshots=changed`.

## Acessibilidade

Todo controle deve ter nome acessível, foco visível, estado de carregamento e
mensagem de erro anunciável. Overlays devem usar os componentes oficiais para
travar foco, fechar com Escape e devolver foco ao acionador.

## Diálogos de confirmação

Toda pergunta "tem certeza?" do Backoffice passa por uma única primitiva,
`window.BackofficeDialog.confirm` (`public/backoffice/assets/js/backoffice-dialog.js`,
carregada pelo `index.html` antes do router). Ela substitui o
`FokusStyles.confirm` e o `confirm()` do navegador, que o
`backoffice:contract:check` recusa em qualquer script do Backoffice.

```js
const confirmed = await window.BackofficeDialog.confirm({
    title: "Remover esta empresa?",
    message: "A empresa sai da listagem do backoffice.",
    confirmText: "Remover empresa",
    cancelText: "Voltar",
    variant: "danger", // danger (padrão), warning ou primary
    returnFocus: () => list.querySelector(`[data-company-id="${id}"]`), // opcional
});
```

| Regra | Comportamento |
| --- | --- |
| Resposta | `Promise<boolean>`. Só o botão de confirmar devolve `true`. |
| Saídas | Esc, clique no fundo escurecido e Cancelar (inclusive Enter, onde o foco começa) devolvem `false`. |
| Foco | Começa em Cancelar, circula só entre os botões com Tab e Shift+Tab e volta para quem abriu o diálogo. Se esse elemento saiu do DOM, vai para `returnFocus`, para um elemento com o mesmo `id` ou para `#page-content`. |
| Semântica | `<dialog>` nativo aberto com `showModal()`, `role="alertdialog"`, título em `aria-labelledby` e mensagem em `aria-describedby`. O resto da página fica inerte e o diálogo fica na camada do topo, sem `z-index`. |
| Overlays por baixo | Teclas e cliques do diálogo não chegam ao documento: o drawer ou modal do Fokus Styles que abriu a pergunta não fecha junto. O Esc que pediu a confirmação (fechar um drawer com dados pendentes) não fecha o diálogo recém-aberto. |
| Concorrência | Um segundo pedido com um diálogo aberto devolve `false` sem abrir outro. |
| bfcache | Na suspensão (`fokus:backoffice-suspend`, quando a guarda deixa o `<html>` inerte) o diálogo aberto fecha com `false`, e nenhum abre enquanto o Backoffice está suspenso ou o documento está inerte. |
| Texto | Título, mensagem e botões entram por `textContent`; nunca HTML. |

A guarda de saída do router (`router.setLeaveGuard(guarda)`) deve devolver a
resposta da primitiva: `confirmLeave()` converte o resultado em booleano e só
sai da página com `true`. Os estilos ficam em
`public/backoffice/assets/css/components/dialog.css`, com os tokens da paleta
carvão e couro, foco âmbar de 3px (`--admin-signal`), animação apenas sem
movimento reduzido e bordas visíveis em cores forçadas.

Diálogos com campos (motivo, valor, justificativa) continuam como `fs-modal`
nas páginas e são migrados página a página. Todo diálogo de página está em
`tests/Frontend/backoffice-modal-a11y-contract.cjs`; diálogo novo fora da lista,
`<dialog>` novo no shell ou outro script que crie diálogos reprovam o contrato.

## Mensagens e regiões vivas

As mensagens do shell saem de duas regiões vivas, presentes desde o carregamento:
`#backoffice-live-polite` (`aria-live="polite"`) e `#backoffice-live-assertive`
(`aria-live="assertive"`). `window.FokusToast.show(mensagem, tom)` mostra o
toast e anuncia "Título: mensagem" pela região educada (sucesso, informação,
aviso) ou pela assertiva (erro). A pilha `#backoffice-toast-container` é só
visual: os toasts não têm `role` nem `aria-live` próprios, para que cada
mensagem seja lida uma única vez. Para anunciar sem toast, use
`window.FokusToast.announce(texto, { assertive })`. Estados locais de um
componente (carregamento da página, contagem de resultados da busca) ficam
junto do componente.

## Registro de páginas e navegação

O registro de páginas em `public/backoffice/assets/js/backoffice-router.js`
(`pageList` e `navigationGroups`) é a única lista de páginas do Backoffice.
Cada página é declarada uma vez, com:

| Campo | Uso |
| --- | --- |
| `id` | Identificador estável, igual ao fragmento `pages/<id>.html`. |
| `route` | Endereço canônico `/backoffice/<route>`. |
| `aliases` | Endereços antigos que continuam abrindo a página. |
| `label` e `icon` | Texto e ícone Streamline (PNG em `assets/icons`) no menu. |
| `group` | Área do menu (`navigationGroups`). |
| `module` | Módulo ES da página, quando ela já saiu do script legado. |
| `permission` | Permissão da plataforma exigida (`platform.*`). |
| `role` | Papel exigido, para áreas restritas a um papel. |
| `commands` | Ações da página na paleta de comandos: `id`, `label`, `trigger` (controle da página), `keywords` e, quando a ação é mais restrita que a página, `role` e `permission`. |
| `navigation: false` | Página fora do menu, com o motivo em `navigationExclusion`. |
| `fragment` | Fragmento de outra página, quando várias rotas usam o mesmo HTML e módulo (Reembolsos e Conciliação usam `pagamentos`); o módulo decide pela página em `context.page`. |
| `keywords` | Termos que também acham a página na paleta de comandos. |
| `parent` | Página do menu que fica marcada (`aria-current="true"`) quando esta, fora do menu, está aberta. |

Desse registro saem a lista de rotas aceitas pelo router
(`BackofficeRouteAliases`), o menu lateral e o menu do celular
(`window.BackofficeNavigation`). O shell (`index.html` e
`backoffice-shell.js`) não tem lista de páginas, permissões ou rotas própria, e
`npm run backoffice:contract:check` falha se uma lista assim voltar.

A navegação segue o Fokus Law:

- **Menu lateral** (`<nav aria-label="Áreas">`): seis áreas, uma por tarefa da
  equipe (Hoje, Clientes, Cobrança, Catálogo, Equipe e acessos, Auditoria e
  saúde). O clique abre a primeira página da área que o perfil pode abrir. A
  área da página aberta tem `aria-current="true"` e mostra as páginas dela logo
  abaixo, com `aria-current="page"` na página aberta. Área com uma página só é
  o link direto da página.
- **Menu recolhido**: até 1279 px o menu começa só com os ícones das áreas, e o
  botão no fim dele expande ou recolhe (`aria-expanded`,
  `aria-controls="backoffice-areas"`). O nome da área continua acessível e
  aparece no `title`.
- **Celular** (até 760 px): o menu lateral sai da tela e o botão do cabeçalho
  abre um `<dialog>` com todas as áreas e páginas; Esc, "Fechar" ou clique no
  fundo fecham e o foco volta ao botão. O cabeçalho fica fixo no topo ao rolar.

O nome acima do título de cada página é o da área dela no menu.

Área sem página acessível ao perfil não aparece. Página que o perfil não pode
abrir não é desenhada; o endereço direto mostra "Você não tem acesso a esta
página". O menu só esconde: quem autoriza é o servidor, em cada endpoint. A
regra de acesso (`role` e `permission`) é uma só, usada pelo router e pelo
menu, e `tests/Frontend/backoffice-navigation-registry.test.mjs` e
`tests/browser/backoffice-navigation-parity.spec.mjs` conferem a paridade para
superadministrador, administrador comercial e um perfil só com
`platform.access`.

Os estilos ficam em `public/backoffice/assets/css/layout/navigation.css`, com
os tokens `--bo-sidebar-*` da paleta carvão e couro (ver "Temas claro e
escuro") e foco âmbar de 3px (`--admin-signal`). Ícones do menu são PNGs Streamline com `alt=""`.

### Paleta de comandos

O campo do cabeçalho (`Ctrl+K` ou `Cmd+K`) abre a paleta de comandos
(`backoffice-command-palette.js`). Ela reúne, nesta ordem de origem, as ações
declaradas em `commands`, um "ir para" por página do menu e os registros de
`/api/backoffice/search`. O grupo do melhor resultado aparece primeiro.

- **Permissão**: só aparece a ação que o perfil pode executar. Ao declarar uma
  ação, use a mesma permissão que a rota da API exige; o servidor continua
  autorizando.
- **Execução**: a ação abre a página dela e aciona o `trigger`, que é o botão
  que a pessoa usaria ali. Confirmação, validação e auditoria são as da página.
  Se o botão não ficar disponível em 4 segundos, um aviso explica.
- **Teclado e leitor de tela**: combobox com listbox da WAI-ARIA. O foco fica no
  campo, as setas escolhem (`aria-activedescendant`), Enter executa e Esc fecha.
  Sem texto digitado, nada vem escolhido.
- **Telas de até 700 px**: o campo não aparece, e a paleta também não.

## Temas claro e escuro

O admin tem tema claro e escuro (REI-792, etapa 6). O padrão segue
`prefers-color-scheme`; o menu da conta, no cabeçalho, oferece **Claro**,
**Escuro** e **Sistema**, e a escolha fica no `localStorage`.

### Tokens

- Toda cor de tela sai de um token semântico `--bo-*`, declarado uma vez em
  `public/backoffice/assets/css/themes/theme.css` (bloco
  `html[data-role="admin"]`) como `light-dark(claro, escuro)`. O valor claro é
  o que o admin já usava; o escuro é oklch na matiz 64 (couro), com croma baixo.
  Nada de roxo, e a matiz não é a do Fokus Law.
- `color-scheme` vem do `data-theme` do `<html>`
  (`html[data-theme="dark"] { color-scheme: dark }`); é isso que escolhe o
  lado do `light-dark()`. Controles nativos (select, scrollbar) acompanham.
- Papéis: tela (`--bo-canvas`, `--bo-canvas-alt`, `--bo-header`), superfície
  (`--bo-surface`, `-raised`, `-subtle`, `-muted`, `-neutral`, `-gray`),
  texto (`--bo-ink`, `-emphasis`, `-body`, `-soft`, `-muted`, `-subtle`,
  `-disabled`, `-neutral`, `-neutral-soft`, `-gray`), linhas (`--bo-line`,
  `-soft`, `-header`, `-neutral`, `-gray`, `-hairline`), linha de controle
  (`--bo-control-line`, `-strong`), acento couro (`--bo-accent`, `-strong`,
  `-soft`, `--bo-on-accent`), ação (`--bo-primary`, `--bo-on-primary`,
  `--bo-secondary`, `--bo-on-secondary`), foco (`--bo-focus`, âmbar #ED9B33
  nos dois temas, com `--bo-focus-keyline`), navegação (`--bo-sidebar-*`),
  status (`--bo-success-*`, `--bo-warning-*`, `--bo-danger-*`, `--bo-info-*`),
  selos (`--bo-badge-neutral-*`), esqueleto (`--bo-skeleton`, `-shine`),
  sombras e fundo de diálogo e gaveta (`--bo-shadow-*`, `--bo-scrim`).
- Os tokens do Fokus Styles que o admin usa (`--fs-color-*`, `--fs-alert-*`,
  `--fs-tooltip-*`) são repostos no mesmo arquivo a partir dos `--bo-*`, para
  `html[data-role="admin"]` e para `[data-fs-theme]` (componentes levados ao
  `<body>`). As regras do Cloud que o `fokus.css` gerado traz com cor fixa
  (`fs-card-panel`, `fs-filter-form`, `fs-table-records`, selos de 80 px) são
  repostas em `themes/fokus-cloud.css`, já que o `fokus.css` não se edita.
- Ícones Streamline monocromáticos ficam claros no escuro por
  `--bo-icon-filter`; os coloridos (`*-Colors*.png`) não mudam. Ícone sobre o
  botão primário usa `--bo-icon-on-primary-filter`.
- Página nova não declara cor: usa os `--bo-*`. `npm run backoffice:contract:check`
  rejeita hex, `rgb()` e `rgba()` literais em `public/backoffice/assets/css`
  fora de `base/colors.css`, `base/variables.css` e `themes/theme.css`
  (inclusive como fallback de `var()`). A única exceção é
  `utilities/print.css` com `#fff` e `#000`: impressão sai em branco e preto
  puros em qualquer tema.

### Script de boot

`public/backoffice/assets/js/theme-boot.js` é carregado de forma síncrona no
`<head>`, antes do CSS, em `index.html`, `ativar.html`,
`confirmar-email.html` e `redefinir-autenticador.html`. É arquivo externo
porque a CSP só aceita `script-src 'self'`. Antes do primeiro desenho ele põe
no `<html>`:

- `data-theme` (`light` ou `dark`) e `data-fs-theme` com o mesmo valor;
- `data-theme-choice` (`system`, `light` ou `dark`).

A escolha fica em `localStorage["fokus-cloud-admin.theme"]`. Em **Sistema**,
ele acompanha a mudança de `prefers-color-scheme` sem recarregar; o evento
`storage` leva a escolha para as outras abas. A API é
`window.FokusBackofficeTheme` (`getChoice`, `getTheme`, `setChoice`) e cada
troca dispara `fokus:backoffice-theme`. Só o `<html>` leva `data-theme`:
componentes do Fokus Styles levados ao `<body>` copiam o `data-fs-theme`, e
`tests/browser/backoffice-theme.spec.mjs` falha se outro elemento ganhar
`data-theme`.

### Escolha no menu da conta

O menu da conta tem um `role="radiogroup"` rotulado "Tema" com três botões
`role="radio"` e `aria-checked`. Só o item marcado entra no Tab; setas, Home e
End mudam a escolha e o foco; Esc fecha o menu e devolve o foco ao botão da
conta. O círculo do rádio é desenhado em CSS (não há ícone Streamline para
tema). A lógica fica em `backoffice-shell.js`.

### Contraste (WCAG AA)

`node tools/check-backoffice-theme-contrast.mjs` (parte de
`npm run backoffice:contract:check`) resolve cada par nos dois temas e falha
abaixo de 4,5:1 para texto e 3:1 para limites de componente e foco. Fundos
translúcidos são compostos sobre a superfície onde aparecem. Para o anel de
foco, basta o âmbar ou o contorno atingir 3:1. Tabela gerada com
`--markdown` (frente / fundo resolvidos):

| Uso | Mínimo | Claro | Escuro |
| --- | --- | --- | --- |
| Texto principal na tela | 4.5:1 | 16.27:1 (#1a1714 / #f7f4ef) | 15.02:1 (#efeae4 / #191714) |
| Texto principal na superfície | 4.5:1 | 17.85:1 (#1a1714 / #ffffff) | 13.43:1 (#efeae4 / #25211d) |
| Texto principal em linha sob o ponteiro | 4.5:1 | 16.41:1 (#1a1714 / #f7f5f3) | 12.05:1 (#efeae4 / #2e2925) |
| Texto de ênfase no cabeçalho | 4.5:1 | 14.33:1 (#2c2620 / #fbfaf8) | 12.96:1 (#e8e2da / #211d1a) |
| Texto de corpo na superfície | 4.5:1 | 11.54:1 (#42372f / #ffffff) | 10.79:1 (#dbd3cb / #25211d) |
| Texto secundário (ink-soft) na superfície | 4.5:1 | 8.27:1 (#5a4c3f / #ffffff) | 9.15:1 (#ccc2b8 / #25211d) |
| Texto secundário (ink-soft) no fundo da lista | 4.5:1 | 7.60:1 (#5a4c3f / #f7f5f3) | 10.02:1 (#ccc2b8 / #1c1916) |
| Texto apagado (ink-muted) na superfície | 4.5:1 | 6.03:1 (#706051 / #ffffff) | 7.98:1 (#c2b5a9 / #25211d) |
| Texto apagado (ink-muted) em superfície suave | 4.5:1 | 5.55:1 (#706051 / #f7f5f3) | 7.16:1 (#c2b5a9 / #2e2925) |
| Texto sutil (ink-subtle) na superfície | 4.5:1 | 4.80:1 (#816f5f / #ffffff) | 6.92:1 (#b6a89c / #25211d) |
| Texto sutil (ink-subtle) no cabeçalho | 4.5:1 | 4.60:1 (#816f5f / #fbfaf8) | 7.21:1 (#b6a89c / #211d1a) |
| Cartão de métrica: legenda (ink-muted) | 4.5:1 | 5.55:1 (#706051 / #f7f5f3) | 7.16:1 (#c2b5a9 / #2e2925) |
| Cartão de métrica: valor | 4.5:1 | 13.74:1 (#2c2620 / #f7f5f3) | 11.16:1 (#e8e2da / #2e2925) |
| Título neutro no painel | 4.5:1 | 13.97:1 (#252525 / #f7f4ef) | 14.58:1 (#ebe7e2 / #191714) |
| Título neutro em cartão | 4.5:1 | 15.20:1 (#252525 / #fefefe) | 12.84:1 (#ebe7e2 / #26221e) |
| Subtítulo neutro no painel | 4.5:1 | 5.50:1 (#706051 / #f7f4ef) | 8.32:1 (#bbafa4 / #191714) |
| Subtítulo neutro em cartão | 4.5:1 | 5.98:1 (#706051 / #fefefe) | 7.33:1 (#bbafa4 / #26221e) |
| Texto cinza legado em fundo cinza | 4.5:1 | 4.80:1 (#686868 / #eeeeee) | 7.04:1 (#c2bcb7 / #33302c) |
| Acento couro como texto na tela | 4.5:1 | 5.50:1 (#706051 / #f7f4ef) | 8.28:1 (#c6ac94 / #191714) |
| Acento couro forte como texto na superfície | 4.5:1 | 8.27:1 (#5a4c3f / #ffffff) | 8.52:1 (#d1b9a4 / #25211d) |
| Avatar: iniciais sobre couro claro | 4.5:1 | 12.50:1 (#2c2620 / #eeeae7) | 9.87:1 (#e8e2da / #37322d) |
| Selo neutro | 4.5:1 | 9.65:1 (#42372f / #eeeae7) | 8.56:1 (#dbd3cb / #37322d) |
| Botão primário: texto | 4.5:1 | 14.94:1 (#ffffff / #2c2620) | 12.06:1 (#1a1613 / #e1d1c0) |
| Botão primário: limite contra a superfície | 3:1 | 14.94:1 (#2c2620 / #ffffff) | 10.77:1 (#e1d1c0 / #25211d) |
| Botão secundário: texto | 4.5:1 | 6.03:1 (#ffffff / #706051) | 8.29:1 (#1a1613 / #c4ac97) |
| Passo selecionado: texto sobre couro | 4.5:1 | 7.60:1 (#f7f5f3 / #5a4c3f) | 9.53:1 (#1a1613 / #d1b9a4) |
| Linha de controle (campo) na superfície | 3:1 | 4.80:1 (#816f5f / #ffffff) | 4.04:1 (#8b7d71 / #25211d) |
| Linha de controle (campo) em superfície suave | 3:1 | 4.42:1 (#816f5f / #f7f5f3) | 3.62:1 (#8b7d71 / #2e2925) |
| Foco (âmbar ou contorno) na superfície | 3:1 | 17.85:1 (#1a1714 / #ffffff) | 7.12:1 (#ed9b33 / #25211d) |
| Foco (âmbar ou contorno) na tela | 3:1 | 16.27:1 (#1a1714 / #f7f4ef) | 7.97:1 (#ed9b33 / #191714) |
| Foco (âmbar ou contorno) em superfície suave | 3:1 | 16.41:1 (#1a1714 / #f7f5f3) | 6.39:1 (#ed9b33 / #2e2925) |
| Foco âmbar na navegação | 3:1 | 6.64:1 (#ed9b33 / #2c2620) | 8.14:1 (#ed9b33 / #181411) |
| Contorno do anel contra o âmbar | 3:1 | 7.94:1 (#1a1714 / #ed9b33) | 8.63:1 (#0f0d0b / #ed9b33) |
| Foco do cabeçalho (fs-focus-color) na superfície | 3:1 | 14.33:1 (#2c2620 / #fbfaf8) | 11.22:1 (#e1d1c0 / #211d1a) |
| Linha do gráfico na superfície | 3:1 | 6.03:1 (#706051 / #ffffff) | 7.40:1 (#c6ac94 / #25211d) |
| Navegação: área aberta | 4.5:1 | 9.58:1 (#f7f5f3 / #443f39) | 11.73:1 (#f2f0ed / #322f2c) |
| Navegação: nome do sistema | 4.5:1 | 13.74:1 (#f7f5f3 / #2c2620) | 16.05:1 (#f2f0ed / #181411) |
| Navegação: link do menu | 4.5:1 | 12.50:1 (#eeeae7 / #2c2620) | 13.78:1 (#e4dfda / #181411) |
| Navegação: texto de apoio | 4.5:1 | 8.02:1 (#c7bcb3 / #2c2620) | 9.44:1 (#c2b9b0 / #181411) |
| Navegação: link sob o ponteiro | 4.5:1 | 10.21:1 (#f7f5f3 / #403b35) | 12.47:1 (#f2f0ed / #2d2a27) |
| Navegação: item ativo | 4.5:1 | 16.41:1 (#1a1714 / #f7f5f3) | 13.77:1 (#181411 / #e6ded8) |
| Sucesso: selo de status | 4.5:1 | 7.34:1 (#076042 / #edfff8) | 8.30:1 (#80daac / #153223) |
| Sucesso: aviso de formulário | 4.5:1 | 5.27:1 (#06754e / #e8f9f3) | 8.32:1 (#80daac / #282e26) |
| Sucesso: status de assinatura (painel) | 4.5:1 | 5.31:1 (#28734b / #eef8f1) | 8.30:1 (#80daac / #153223) |
| Atenção: selo de status | 4.5:1 | 8.30:1 (#623b21 / #f5eecc) | 8.33:1 (#edc47d / #3b2a12) |
| Atenção: aviso de formulário | 4.5:1 | 7.55:1 (#724621 / #fbf8eb) | 8.33:1 (#edc47d / #3b2a12) |
| Atenção: status de assinatura (painel) | 4.5:1 | 5.00:1 (#8d641d / #fff8e9) | 8.33:1 (#edc47d / #3b2a12) |
| Atenção: retorno de campo | 4.5:1 | 13.21:1 (#381e10 / #f5eecc) | 8.33:1 (#edc47d / #3b2a12) |
| Erro: selo de status e caixa de erro | 4.5:1 | 6.67:1 (#af0505 / #fff0f0) | 7.41:1 (#f8a49d / #41211e) |
| Erro: status de assinatura (painel) | 4.5:1 | 5.31:1 (#a74740 / #fff2f0) | 7.41:1 (#f8a49d / #41211e) |
| Erro: Sair no menu da conta | 4.5:1 | 5.13:1 (#c53d35 / #ffffff) | 8.25:1 (#f8a49d / #25211d) |
| Erro: Sair sob o ponteiro | 4.5:1 | 4.63:1 (#c53d35 / #fff0ee) | 7.41:1 (#f8a49d / #41211e) |
| Erro: retorno de campo | 4.5:1 | 6.67:1 (#af0505 / #fff0f0) | 7.41:1 (#f8a49d / #41211e) |
| Informação: selo de status | 4.5:1 | 8.64:1 (#0a4c70 / #f0f9ff) | 8.13:1 (#98cceb / #162e3c) |
| Informação: aviso de formulário | 4.5:1 | 5.61:1 (#00699e / #f0f9ff) | 8.13:1 (#98cceb / #162e3c) |
| Diálogo: título | 4.5:1 | 17.85:1 (#1a1714 / #ffffff) | 13.43:1 (#efeae4 / #25211d) |
| Diálogo: borda de perigo | 3:1 | 4.06:1 (#fc0606 / #ffffff) | 5.17:1 (#ea6a64 / #25211d) |
| Diálogo: borda padrão (couro) | 3:1 | 8.27:1 (#5a4c3f / #ffffff) | 8.52:1 (#d1b9a4 / #25211d) |
| Gaveta: rótulo em superfície suave | 4.5:1 | 5.55:1 (#706051 / #f7f5f3) | 7.16:1 (#c2b5a9 / #2e2925) |
| Marcador de atividade: criação | 3:1 | 4.68:1 (#18845b / #ffffff) | 6.35:1 (#44b782 / #25211d) |
| Marcador de atividade: pausa | 3:1 | 3.96:1 (#ab7523 / #ffffff) | 7.33:1 (#e1a447 / #25211d) |
| Marcador de atividade: exclusão | 3:1 | 5.07:1 (#c53d4b / #ffffff) | 5.17:1 (#ea6a64 / #25211d) |
| Fokus Styles: alerta primário | 4.5:1 | 12.50:1 (#2c2620 / #eeeae7) | 9.87:1 (#e8e2da / #37322d) |
| Fokus Styles: alerta secundário | 4.5:1 | 9.65:1 (#42372f / #eeeae7) | 8.56:1 (#dbd3cb / #37322d) |
| Fokus Styles: alerta de informação | 4.5:1 | 8.64:1 (#0a4c70 / #f0f9ff) | 8.13:1 (#98cceb / #162e3c) |
| Fokus Styles: alerta de sucesso | 4.5:1 | 8.82:1 (#02501c / #e5f9e7) | 8.30:1 (#80daac / #153223) |
| Fokus Styles: alerta de atenção | 4.5:1 | 8.25:1 (#61440d / #fff5e5) | 8.33:1 (#edc47d / #3b2a12) |
| Fokus Styles: alerta de erro | 4.5:1 | 12.35:1 (#4e0d0e / #fce2e0) | 7.41:1 (#f8a49d / #41211e) |
| Fokus Styles: dica (tooltip) | 4.5:1 | 17.85:1 (#ffffff / #1a1714) | 15.03:1 (#1a1613 / #efeae4) |
| Fokus Styles: botão de perigo | 4.5:1 | 5.13:1 (#ffffff / #cc3335) | 5.79:1 (#1a1613 / #ea6a64) |
| Selo fs-badge-soft-primary | 4.5:1 | 12.65:1 (#221e19 / #e1e1e0) | 8.60:1 (#e9dfd4 / #403934) |
| Selo fs-badge-soft-secondary | 4.5:1 | 9.47:1 (#41382f / #ebe9e7) | 7.94:1 (#dccec1 / #3b342e) |
| Selo fs-badge-soft-success | 4.5:1 | 5.92:1 (#146b32 / #ddf9e7) | 7.60:1 (#a2d3b8 / #2a362b) |
| Selo fs-badge-soft-warning | 4.5:1 | 5.46:1 (#7f5f22 / #fef5e2) | 7.86:1 (#e9cb9d / #3f3323) |
| Selo fs-badge-soft-danger | 4.5:1 | 9.03:1 (#6a2423 / #f8e2e3) | 7.17:1 (#edb1ab / #412b27) |
| Selo fs-badge-soft-info | 4.5:1 | 9.56:1 (#0e3c52 / #dbeaf1) | 7.71:1 (#b3cfdd / #2f3437) |

76 pares de tokens atendem ao WCAG AA nos temas claro e escuro.

## Processo para novas páginas

1. Criar a base com `npm run backoffice:page:new -- --id=... --title="..."`.
   O gerador cria o fragmento declarativo e o módulo de ciclo de vida.
2. Declarar a página no registro (`pageList` em `backoffice-router.js`):
   `id`, `route`, `label`, `icon`, `group`, `module` e a regra de acesso
   (`permission` e/ou `role`). A posição na lista é a posição no menu. Não
   edite `index.html` nem `backoffice-shell.js`: o menu aparece sozinho.
3. Incluir a rota (e os `aliases`) na lista de `/backoffice/{page?}` em
   `routes/web.php`; sem isso o endereço direto responde 404. O
   `backoffice:contract:check` confere as duas listas.
4. Conferir a regra de acesso com a permissão que o servidor exige no endpoint
   e acrescentar a página às expectativas de perfil em
   `tests/Frontend/backoffice-navigation-registry.test.mjs` e
   `tests/browser/backoffice-navigation-parity.spec.mjs`.
5. Implementar `mount(root, context)` e retornar uma função de descarte. O
   descarte remove listeners, timers, requests e overlays criados pela página.
6. Escolher somente classes oficiais e composições desta página; hooks de
   dados não podem ser usados como classes visuais.
7. Executar `npm run backoffice:contract:check`, `npm run tokens:check` e os
   testes da aplicação antes de solicitar revisão visual.
8. Validar desktop, tablet, mobile, teclado, carregamento, vazio, erro,
   criação, edição e detalhes. O shell nunca pode renderizar antes da resposta
   autorizada de `/backoffice/auth/me`.
9. Criar CSS local somente para um caso exclusivo do shell e registrar a
   razão. Necessidades genéricas pertencem ao repositório `fokus-styles`.

## Páginas em React

A Ficha da empresa (`/backoffice/empresa?id=...`), a Fila de trabalho da
Cobrança (`/backoffice/cobranca`), os Módulos por plano (`/backoffice/catalogo`) e
as Publicações (`/backoffice/publicacoes`) do Catálogo e o Suporte, os Administradores,
os Papéis e as Sessões de Equipe e acessos são escritos em React e TypeScript. As regras
das próximas são as mesmas:

- O código fica em `resources/js/backoffice/<página>/`, e a entrada
  (`index.tsx`) exporta `mount(root, context)` e devolve a função de descarte,
  como qualquer outro módulo. O tipo do contexto está em
  `resources/js/backoffice/page-context.ts`.
- `npm run backoffice:react:build` confere os tipos e grava o módulo em
  `public/backoffice/assets/js/<página>-page.js`. Esse arquivo é versionado,
  porque a publicação não roda npm, e não deve ser editado à mão. O
  `backoffice:contract:check` falha se ele estiver desatualizado.
- O React e as peças comuns do nosso código
  (`resources/js/backoffice/shared/`) saem uma vez só, em
  `react-shared-<hash>.js`, que as páginas importam; o que só parte delas usa pode
  sair num segundo arquivo com o mesmo prefixo. O gerador apaga as versões
  anteriores; versione a troca inteira.
- O fragmento HTML traz só o `<main>` e o `<link>` da folha da página. Classes,
  tokens e ícones são os mesmos das demais páginas. Páginas da mesma área podem dividir
  o módulo e o fragmento, como as duas do Catálogo: `context.page` diz qual delas abrir.
- O cabeçalho com as abas da área é `AreaHeader`, e o aviso do resultado de uma ação é
  `Alert`, ambos em `shared/parts.tsx`. As classes que mais de uma página usa (campo com
  rótulo, link, colunas, linha do tempo, pares de rótulo e valor e matriz) ficam em
  `components/list-page.css`, com o prefixo `backoffice-`; a folha da página traz só o que é dela.
- Uma alteração com motivo usa um formulário na própria página, junto do registro, com o
  efeito escrito antes do envio. Recusa do servidor mostra o motivo e mantém o
  preenchido; sem resposta, ou com erro interno, a tela recarrega e pede para conferir a
  situação antes de tentar de novo. Confirmação sem campo usa `window.BackofficeDialog.confirm`.
- O que a página precisa para abrir vai no endereço, e outra página a abre com
  `context.router.navigate(id, { search: "?id=..." })`.

## Contrato imutável de ciclo de vida

`public/backoffice/assets/js/backoffice-router.js` é o único carregador de
fragmentos. Ele controla rota, histórico, permissões, cancelamento de
requisições, estilos exclusivos e descarte da página anterior. O contexto de
montagem contém `admin`, `permissions`, `api`, `router`, `root`, `signal`, `page` (a
página aberta) e `areaTabs` (o HTML das abas da área, para páginas em React).

Os fragmentos legados continuam atendidos por uma ponte de compatibilidade
durante a migração, mas páginas novas não podem adicionar scripts inline. Todo
novo comportamento deve estar no módulo da página. Drawers portaled recebem
um proprietário de página e são removidos pelo ciclo de descarte, evitando IDs
duplicados após troca de rota.
