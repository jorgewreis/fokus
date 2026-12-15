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
| `group` | Grupo do trilho de módulos (`navigationGroups`). |
| `module` | Módulo ES da página, quando ela já saiu do script legado. |
| `permission` | Permissão da plataforma exigida (`platform.*`). |
| `role` | Papel exigido, para áreas restritas a um papel. |
| `navigation: false` | Página fora do menu, com o motivo em `navigationExclusion`. |

Desse registro saem a lista de rotas aceitas pelo router
(`BackofficeRouteAliases`), o trilho de módulos, o painel e o menu do celular
(`window.BackofficeNavigation`). O shell (`index.html` e
`backoffice-shell.js`) não tem lista de páginas, permissões ou rotas própria, e
`npm run backoffice:contract:check` falha se uma lista assim voltar.

A navegação segue o Fokus Law:

- **Trilho de módulos** (`<nav aria-label="Módulos">`): um círculo por grupo,
  com o nome do grupo como nome acessível e `aria-current="true"` no grupo da
  página aberta. O clique abre a primeira página do grupo que o perfil pode
  abrir.
- **Painel** (`<nav aria-label="Navegação administrativa">`): título do grupo
  e as páginas dele, com `aria-current="page"` na página aberta. Abre por
  padrão a partir de 1280 px e recolhe pelo botão do trilho
  (`aria-expanded`, `aria-controls="backoffice-panel"`).
- **Celular** (até 760 px): o trilho sai da tela e o botão do cabeçalho abre um
  `<dialog>` com todos os grupos e páginas; Esc, "Fechar" ou clique no fundo
  fecham e o foco volta ao botão. O cabeçalho fica fixo no topo ao rolar.

Grupo sem página acessível ao perfil não aparece. Página que o perfil não pode
abrir não é desenhada; o endereço direto mostra "Você não tem acesso a esta
página". O menu só esconde: quem autoriza é o servidor, em cada endpoint. A
regra de acesso (`role` e `permission`) é uma só, usada pelo router e pelo
menu, e `tests/Frontend/backoffice-navigation-registry.test.mjs` e
`tests/browser/backoffice-navigation-parity.spec.mjs` conferem a paridade para
superadministrador, administrador comercial e um perfil só com
`platform.access`.

Os estilos ficam em `public/backoffice/assets/css/layout/navigation.css`, com
os tokens da paleta carvão e couro (`--color-umber-*`) e foco âmbar de 3px
(`--admin-signal`). Ícones do menu são PNGs Streamline com `alt=""`.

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

## Contrato imutável de ciclo de vida

`public/backoffice/assets/js/backoffice-router.js` é o único carregador de
fragmentos. Ele controla rota, histórico, permissões, cancelamento de
requisições, estilos exclusivos e descarte da página anterior. O contexto de
montagem contém `admin`, `permissions`, `api`, `router`, `root` e `signal`.

Os fragmentos legados continuam atendidos por uma ponte de compatibilidade
durante a migração, mas páginas novas não podem adicionar scripts inline. Todo
novo comportamento deve estar no módulo da página. Drawers portaled recebem
um proprietário de página e são removidos pelo ciclo de descarte, evitando IDs
duplicados após troca de rota.
