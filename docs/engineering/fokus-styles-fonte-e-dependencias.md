# Fokus Styles no Law: fonte de verdade e dependências (REI-777)

## Quem é a fonte de verdade
O **código-fonte** do Fokus Styles vive em [`packages/styles/`](../../packages/styles/) neste monorepo. O **Law consome o pacote publicado**: `apps/law-web` declara `"fokus-styles": "^3.0.0"` e o `package-lock.json` resolve para `https://registry.npmjs.org/fokus-styles/-/fokus-styles-3.0.0.tgz`. `packages/styles` não está nos `workspaces` da raiz, então uma mudança na pasta **não** chega ao Law até ser publicada.

## Como uma mudança no estilo chega ao Law
1. Alterar o código em `packages/styles/` e passar a suíte do pacote (`Styles CI`).
2. Publicar uma versão pelo fluxo de [packages/styles/CONTRIBUTING.md](../../packages/styles/CONTRIBUTING.md#processo-de-release) (tag `styles-vX.Y.Z`, npm Trusted Publishing). A publicação é decisão do mantenedor, nunca automática.
3. Em outro PR, subir `fokus-styles` em `apps/law-web/package.json` e atualizar o `package-lock.json` (`npm install fokus-styles@X.Y.Z --workspace @fokus/law-web`). Rodar `npm run test:e2e:ci`.

## Quais partes o Law carrega
O pacote inteiro (`import 'fokus-styles'`) tem 441 KB de CSS, e o Law usa uns 30 seletores dele. Desde 14/12/2026 o Law compila só as partes que usa, a partir do SCSS que vem dentro do próprio pacote publicado:

- [`apps/law-web/app/fokus-styles.scss`](../../apps/law-web/app/fokus-styles.scss) lista os módulos, na ordem do `scss/fokus.scss` do pacote: tokens, base, caixa de seleção, botão, cartão, selo, paleta de comandos, menu, estado vazio, etiqueta e os temas (marcas e escuro).
- O tema escuro entra sozinho (`themes/dark`). As marcas de exemplo do pacote (violet, corporate, vibrant) ficam de fora, porque a do Law está em `brand-law.css`.
- O `next.config.ts` aponta o `sassOptions.loadPaths` para a raiz do pacote instalado. O `sass` é `devDependency` do `law-web` e roda só no build.
- O teste `apps/law-web/app/fokus-styles.test.ts` compila o arquivo e falha se o Law usar uma classe `fs-*` do pacote que ficou de fora, com o nome da classe. Ao usar um componente novo do Fokus Styles, acrescente o módulo dele no `.scss`.
- Resultado: o CSS do Fokus Styles caiu de 323 KB para 62 KB minificado (44 KB para 12 KB com gzip), e o CSS inicial de uma tela, de cerca de 515 KB para cerca de 250 KB. Os estilos computados de 23 telas, nos temas claro e escuro, ficaram idênticos antes e depois.

## Marca `law`
O `<html>` do Law usa `data-fs-brand="law"`. A marca fica em [`apps/law-web/app/brand-law.css`](../../apps/law-web/app/brand-law.css), na camada `tokens` do pacote. Ela liga os tokens `--fs-*` que os componentes do pacote leem às cores e escalas do Law (`--law-*`, em `styles.css`):

- primária, sucesso, alerta e perigo, com os pares de texto sobre elas (`--fs-color-on-*`);
- neutros: texto, texto apagado, borda, superfície e fundo de passagem do mouse;
- fonte e raios.

As cores continuam nos `--law-*`, já com o par escuro em `light-dark()`, então uma regra só serve aos dois temas. O seletor `html[data-fs-brand="law"]` vence o tema escuro do pacote. Com cores forçadas (alto contraste do Windows), os neutros ficam com as cores de sistema do pacote. Uma cor nova do Law entra em `styles.css`; a marca só aponta para ela.

Não copie arquivos de `dist/` do pacote para o Law e não aponte o Law para a pasta local: isso criaria uma segunda versão do tema sem proveniência. Para testar uma mudança antes de publicar, gere o pacote com `npm pack` em `packages/styles` e instale o `.tgz` só na sua máquina, sem commitar.

## Ícones

Desde 14/12/2026 os ícones vêm do Fokus Icons (conjunto Lucide, licença ISC), distribuído pelo próprio `fokus-styles`. Os PNGs Streamline de `public/icons/streamline` saíram.

- **Componente.** O componente é o `Icon` do `@fokus/ui` (`packages/ui/src/icons.tsx`). Cada ícone usado é importado de `fokus-styles/icons/<nome>.js`, então só eles entram no bundle. A declaração de tipos desses módulos fica em `packages/ui/src/fokus-icons.d.ts`, incluída pelo `tsconfig` do law-web.
- **Ícone novo.** Para usar outro ícone, acrescente o nome à lista de `icons.tsx`. Os nomes estão em `node_modules/fokus-styles/packages/fokus-icons/svg`.
- **Cor.** O traço usa `currentColor`. A prop `tone` (`neutral`, `primary`, `success`, `warning`, `danger`) liga a cor a um token do Law em `styles.css`. Estado nunca é sinalizado só pela cor: cada estado tem um desenho próprio. Os prazos ficam em `tasks/deadline-state.ts` e as etapas em `law-icons.tsx`.
- **Guarda.** O teste `packages/ui/src/icons.test.tsx` falha se voltar algum PNG Streamline ao código.

## CSS inicial por rota

A meta do plano é que cada rota carregue menos de 150 KB de CSS ao abrir. Em 14/12/2026 o maior valor caiu de 274 KB para 141 KB, e as 27 rotas estão abaixo da meta.

- **Navegadores.** O `apps/law-web/package.json` declara em `browserslist` os navegadores que o Law atende: Chrome e Edge 111, Firefox 121, Safari 16.4. O Firefox 121 é o primeiro com `:has()`, que o Law já usa. Sem essa lista, o Next mirava o Firefox 111, que não conhece `oklch()`, e o CSS repetia cada cor em hex e em `lab()`: um quarto do CSS do Law era essa repetição.
- **CSS junto do componente.** O `styles.css` guarda só o que vale para todas as telas: o shell, os tokens e o que vários módulos usam. Regra que só um componente desenha vai para um CSS com o nome dele, importado por ele (por exemplo `tasks/task-calendar.css`), e assim só carrega nas rotas que o mostram. O CSS do módulo (`tasks.css`, `processes.css`, `sistema.css`) fica com o que vários componentes dividem.
- **Importar não é de graça.** No Next, importar qualquer coisa de um arquivo traz junto o CSS que ele importa, e o dos arquivos que ele importa. Por isso ajudantes usados em muitas telas moram em arquivos leves: `analytics/chart-basics.tsx` (`stagger`, `percent`, `Count`) em vez de `analytics/charts.tsx`, e `tasks/workspace-select.tsx` em vez de `tasks/task-workspace.tsx`. A animação de entrada `analytics-rise`, usada por quase todo módulo, fica em `motion.css`.
- **Visões sob demanda.** Em Tarefas, quadro, calendário, avisos e assinaturas carregam com `next/dynamic` quando são pedidas, e são buscadas logo depois da primeira pintura. O CSS que chega assim entra depois do resto na cascata: um empate de especificidade com outro arquivo passa a ser ganho por ele, então confira os estilos computados ao mover uma visão para carga sob demanda.
- **Regras mortas.** O teste `apps/law-web/app/css-usage.test.ts` falha se uma regra só usa classes que nenhum componente desenha. Classes que bibliotecas põem no DOM (`react-grid-*`) ficam liberadas.
- **Orçamento.** `npm run check:css-budget` (depois do build) mostra o CSS de cada rota e falha se alguma passar do limite de `scripts/ci/css-budget.mjs`. O CI roda esse passo depois do E2E. O limite é uma catraca: quando um PR reduzir o CSS, baixe o limite para perto do novo máximo, e nunca o suba sem justificar no PR.

## Vulnerabilidades moderadas do `npm audit`
Até 15/12/2026, o `npm audit` apontava 7 vulnerabilidades **moderadas** na mesma cadeia: `css-what` ← `css-select` ← `svgo` ← `postcss-svgo` ← `cssnano-preset-default` ← `cssnano` 8 ← `fokus-styles` 3.0.0.

- **Resolvido (REI-831):** o `law-web` e o `@fokus/ui` passaram a pedir `fokus-styles` `^3.0.1`, que depende do `cssnano` 10. A árvore do monorepo não tem mais `svgo`, `css-select` nem `css-what`, e o `npm audit` registrou 0 vulnerabilidades em 15/12/2026. Não foi preciso `overrides`.
- **Fora do monorepo:** o `apps/cloud` tem lockfile próprio e uma conferência do `fokus.css` gerado; a mesma atualização dele segue o fluxo do Cloud, à parte.
- **Por que a cadeia estava no Law:** `cssnano`, `sass`, `postcss` e `autoprefixer` são `dependencies` de `fokus-styles` porque a CLI publicada (`fokus`, em `packages/fokus-cli`) compila e minifica CSS. O Law compila o SCSS do pacote com o `sass` do próprio `law-web`, só no build, e não executa o `cssnano`.

## ESLint 10 e os plugins do `eslint-config-next`
O monorepo usa o ESLint 10. O `eslint-config-next` 16.5.2 traz `eslint-plugin-react` 7.37.5, `eslint-plugin-jsx-a11y` 6.10.2 e `eslint-plugin-import` 2.32.0, as versões mais novas publicadas, que ainda declaram `peerDependencies` só até o ESLint 9. Por isso o `npm install` mostra o aviso de pares para esses três.

- **Decisão (REI-831, 15/12/2026):** manter o ESLint 10 e subir o que já suporta o 10: `eslint-config-next` 16.5.2, `@next/eslint-plugin-next` 16.5.2, `typescript-eslint` 8.76.0 e `eslint-plugin-react-hooks` 7.1.1. Sem `overrides` fora das faixas declaradas.
- **Como conferir:** o lint roda sem avisos (`--max-warnings 0`) em `law-web` e `law-api`. Se um plugin quebrar no ESLint 10, o lint do CI falha antes do merge.
- **Reavaliar:** quando os três plugins publicarem versão com o ESLint 10 nas `peerDependencies`, ou quando o `eslint-config-next` deixar de depender deles.
