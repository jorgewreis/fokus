# Fokus Styles no Law: fonte de verdade e dependências (REI-777)

## Quem é a fonte de verdade
O **código-fonte** do Fokus Styles vive em [`packages/styles/`](../../packages/styles/) neste monorepo. O **Law consome o pacote publicado**: `apps/law-web` declara `"fokus-styles": "^3.0.0"` e o `package-lock.json` resolve para `https://registry.npmjs.org/fokus-styles/-/fokus-styles-3.0.0.tgz`. `packages/styles` não está nos `workspaces` da raiz, então uma mudança na pasta **não** chega ao Law até ser publicada.

## Como uma mudança no estilo chega ao Law
1. Alterar o código em `packages/styles/` e passar a suíte do pacote (`Styles CI`).
2. Publicar uma versão pelo fluxo de [packages/styles/CONTRIBUTING.md](../../packages/styles/CONTRIBUTING.md#processo-de-release) (tag `styles-vX.Y.Z`, npm Trusted Publishing). A publicação é decisão do mantenedor, nunca automática.
3. Em outro PR, subir `fokus-styles` em `apps/law-web/package.json` e atualizar o `package-lock.json` (`npm install fokus-styles@X.Y.Z --workspace @fokus/law-web`). Rodar `npm run test:e2e:ci`.

Não copie arquivos de `dist/` do pacote para o Law e não aponte o Law para a pasta local: isso criaria uma segunda versão do tema sem proveniência. Para testar uma mudança antes de publicar, gere o pacote com `npm pack` em `packages/styles` e instale o `.tgz` só na sua máquina, sem commitar.

## Vulnerabilidades moderadas do `npm audit`
O `npm audit` aponta 7 vulnerabilidades **moderadas**, todas na mesma cadeia: `css-what` ← `css-select` ← `svgo` ← `postcss-svgo` ← `cssnano-preset-default` ← `cssnano` ← `fokus-styles`. O `css-what` não tem versão corrigida disponível, então não há atualização que feche o alerta hoje.

- **Por que ela está no Law:** `cssnano`, `sass`, `postcss` e `autoprefixer` são `dependencies` de `fokus-styles` porque a CLI publicada (`fokus`, em `packages/fokus-cli`) compila e minifica CSS. O Law só importa o CSS já pronto (`import 'fokus-styles'`) e não executa essa cadeia, nem em build nem em produção.
- **Por que o job de segurança passa:** ele falha apenas em nível **alto** (`npm audit --audit-level=high`). Nenhum alerta alto está aberto.
- **Decisão:** manter como está e reavaliar quando o `css-what` publicar correção ou quando o `cssnano` trocar de dependência. Mover `cssnano` e `sass` para `devDependencies` do pacote **não** serve, porque quebraria a CLI para quem a usa; a saída certa, se a cadeia continuar, é tornar a CLI um pacote à parte ou torná-las `peerDependencies` opcionais, o que é uma mudança de versão do `fokus-styles` e segue o fluxo acima.
