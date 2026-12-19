# Checkout REI-872 — regressão e acessibilidade da Central M1

## Automação executada

Commit testado: `3cd17aa4` (`develop`, 2026-12-19). Navegador disponível: Chromium headless, Google Chrome for Testing `160.0.8195.19`, Playwright `1.66.0`.

- `npm run test:e2e:ci -- apps/law-web/e2e/central-acceptance.spec.ts apps/law-web/e2e/central.spec.ts apps/law-web/e2e/navigation-refinement.spec.ts` — 31 testes passaram.
- `npm run test:e2e:ci -- apps/law-web/e2e/axe.spec.ts --grep /expedicoes` — 14 testes passaram; axe-core verificou WCAG 2.2 A/AA em claro e escuro na Central e nas seis rotas do módulo de expedições.
- As jornadas cobriram dados sintéticos, estados de erro e repetição, autorização, dimensões desktop/tablet/mobile, ausência de overflow, nome de controles, skip link, navegação por teclado, menu móvel e contraste do menu.
- Os testes E2E usam build de produção (`next build`) servido localmente e terminaram sem falhas.

## Verificação de navegadores disponíveis

O workspace local tem Chromium headless, mas não consegue iniciar o WebKit por falta de bibliotecas GTK do sistema. A conexão com o navegador integrado e a alternativa de navegador em nuvem não puderam ser iniciadas neste workspace. A execução do WebKit foi então adicionada ao CI no GitHub Actions.

## CI cross-browser — 19/12/2026

Commit testado: `12eed3aea213dc519e58efefe7df8e73195c0cb1`. [Workflow #50422818673](https://github.com/jorgewreis/fokus/actions/runs/50422818673), concluído com sucesso.

- Suíte completa no Chromium: 447 testes passaram.
- Central, navegação e estados essenciais no WebKit: 31 testes passaram.
- Axe/WCAG 2.2 AA no WebKit para Central e rotas de expedições, claro e escuro: 14 testes passaram.
- Lint, typecheck, cobertura, limite de CSS, segurança, CodeQL, gitleaks e governança passaram.

Essa execução usa WebKit automatizado no runner Linux. Ela não substitui Safari em iPhone/iPad nem validação manual dos dispositivos e tecnologia assistiva.

Firefox, Edge e dispositivos físicos não estão disponíveis neste workspace. Esses cenários ficam **não executados**, não aprovados.

## Roteiro manual ainda necessário antes do aceite de compatibilidade

Responsável pela execução: Jorge, conforme a decisão registrada em REI-691. Usar o roteiro [roteiro-teste-aparelhos.md](./roteiro-teste-aparelhos.md) no commit que estiver em DEV e anexar as evidências por combinação à REI-872:

- Chrome e Edge no computador: abrir a Central, percorrer por teclado e conferir o zoom real de 200%/400%; verificar erros no console.
- Chrome em Android: conferir Central, menu, rolagem e reflow nas larguras de telefone e após rotação.
- Safari em iPhone: conferir shell/iframe, sessão, carregamento da Central, scroll, menu e retorno do login.
- Tecnologia assistiva: registrar leitor de tela, rótulo, foco, mensagens e resultado observado.

Para cada combinação, registrar data, commit, versão do navegador/dispositivo e resultado como passou/falhou/não executado. O aceite da REI-872 e a promoção final para produção aguardam essa revisão manual e as evidências do responsável.
