# Inventário de CSS do Fokus Styles, Backoffice e Fokus Law

Este inventário registra a propriedade e a função das folhas visuais no Cloud
e no shell Law. Ele orienta onde corrigir uma divergência e deve ser atualizado
quando o carregamento ou a responsabilidade de um arquivo mudar.

## Fonte oficial do Fokus Styles

| Arquivo ou origem | Classificação | Regra |
| --- | --- | --- |
| `node_modules/fokus-styles` | Pacote instalado | Cloud fixa a faixa `^3.0.0`; lockfile e pacote instalado resolvem `3.0.0`. Confirme a versão carregada antes de usar uma API. |
| [`fokus.css`](../../public/assets/css/shared/fokus.css) | CSS compilado e sincronizado | Gerado por `tools/sync-fokus-styles.mjs`. Não editar diretamente; corrigir no pacote ou no contrato consumidor e sincronizar. |
| Repositório `fokus-styles`, tag [`v2.7.0`](https://github.com/jorgewreis/fokus-styles/tree/v2.7.0) | Fonte canônica da versão instalada | Mudanças genéricas de componentes, tokens ou estados pertencem ao CSS-fonte do pacote. O checkout antigo denominado `FokusCloud - Styles` aponta para outro repositório (`clarus-css`) e não representa essa versão. |

## Backoffice do Cloud

| Caminho | Classificação | Escopo permitido |
| --- | --- | --- |
| `public/backoffice/assets/css/main.css` e `base/`, `themes/`, `layout/`, `utilities/`, `responsive/` | Shell e compatibilidade do Backoffice | Organização da área administrativa, adaptação de tema e layout. Não duplicar a anatomia de componentes `fs-*`. |
| `public/backoffice/assets/css/components/components.css` | Composição compartilhada do Cloud | Carrega `drawer-form.css` e `toast.css`. Contratos reutilizados por páginas Backoffice devem continuar centralizados aqui ou nas composições correspondentes. |
| `public/backoffice/assets/css/components/drawer-form.css` | Composição compartilhada de registros | Anatomia do drawer e da página de registros do Backoffice; manter hooks de produto e estilos do contrato compartilhado, sem copiar a implementação do offcanvas oficial. |
| `public/backoffice/assets/css/components/toast.css` | Composição compartilhada do Cloud | Apresentação das notificações do shell; comportamento e semântica seguem a API Fokus Styles. |
| `public/backoffice/assets/css/pages/*.css` | Complemento de página | Layout e conteúdo exclusivos da página. Seletores de página não devem redefinir componentes comuns. |
| `public/backoffice/assets/css/components/form-admin.css` | Folha das telas de ativação | Carregada por `ativar.html`, `confirmar-email.html` e `redefinir-autenticador.html`. Rótulos usam `var(--font-mono)`. |
| Tokens de raio e movimento em `base/variables.css` | Escala do Fokus Law (REI-792, etapa 2) | Raios `--radius-xs` 4, `sm` 6, `md` 8, `lg` 12 e `xl` 16, com `--radius-control` e `--radius-card`; movimento `--motion-duration-*` e `--motion-ease-*`. O bloco `html[data-role="admin"]` repassa os mesmos valores aos tokens `--fs-*`. Valor literal novo de raio ou de duração deve usar esses tokens. |
| Folhas removidas em 14/12/2026 | Legado sem carregamento | 21 folhas de `components/` (accordion, avatars, badges, breadcrumbs, buttons, cards, dialogs, dropdowns, feedback, filters, metrics, pagination, popover, progress, refinements, selection, tabs, timeline, toasts, tooltips, upload) e `pages/page-overrides.css` com `pages/pages.css` não entravam em nenhum import nem página. Os componentes vêm do Fokus Styles. |

## Shell Fokus Law integrado ao Cloud

| Caminho ou seletor | Classificação | Escopo permitido |
| --- | --- | --- |
| `resources/views/portal/fokus-law.blade.php` | Entrada do shell | Carrega o CSS oficial sincronizado antes do CSS próprio do Law. Preservar a ordem de cascata e atualizar o cache-buster quando mudar qualquer asset referenciado. |
| `public/portal/assets/fokus-law-shell.css`, classes `.law-*` | Shell e composições de domínio Law | Navegação, estrutura jurídica, contexto da unidade e composições exclusivas do produto. Não recriar botões, campos, cards ou overlays oficiais. |
| `.fokus-law-shell-page` e variáveis `--fs-*` | Tema do produto | Adaptam as primitivas oficiais à paleta Law e à tipografia Google Sans. Cores de marca podem variar; estados, foco, semântica e APIs do componente devem continuar oficiais. |
| Seletores `.law-* .fs-*` | Complemento contextual | Podem definir dimensões ou layout de uma composição Law. Se repetidos em outros produtos ou substituindo estado/API oficial, promover para token, variante ou composição compartilhada. |
| `public/marketing/products/fokus-law.css` | Página pública de marketing | Identidade e narrativa públicas do produto; não é a folha do app autenticado. |

## Critério de alinhamento entre produtos

Backoffice e Law carregam o mesmo `fokus.css` da versão `2.7.0` e utilizam as
classes oficiais para controles comuns. O alinhamento deve conservar essa
anatomia e o contrato de estados do componente, usando tokens de tema para
preservar as paletas e a tipografia de cada produto. Uma diferença de cor
semântica entre marcas não é, isoladamente, uma divergência visual a corrigir.

Ao encontrar um seletor local dirigido a `.fs-*`, confirme primeiro seu
consumidor e compare seu efeito com a API da versão instalada. Mantenha ajustes
de layout específicos do domínio; substitua propriedades de estado, foco,
hover ou active pela API oficial quando ela já cobrir a necessidade.
