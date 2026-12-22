# REI-894 — validação do modelo visual nos dois temas

Somente dados sintéticos. O que segue é automatizado; Safari em iPhone, leitor de tela e computador com placa de vídeo **não foram executados** e dependem do [roteiro nos aparelhos](./roteiro-teste-aparelhos.md), passos 13 a 19.

| Critério | Como é conferido |
|---|---|
| Largura de 320, 768, 1180 e 1920 px sem rolagem horizontal da página | `modelo-visual.spec.ts`, 21 telas |
| Texto com 4,5:1 ou mais sobre o vidro, lido dos pixels da tela | `modelo-visual.spec.ts`, 21 telas nos temas claro e escuro |
| Regras WCAG 2.2 A/AA | `axe.spec.ts` |
| Indicadores em 4, 2 e 1 coluna | `inicio-indicadores.spec.ts` |
| Alinhamento, fundo único e neon em todos os cards | `vidro-telas.spec.ts` |
| Nenhuma fonte, imagem, estilo ou script de fora | `modelo-visual.spec.ts` |
| Tema: troca, persistência e busca reaberta | `dark-theme.spec.ts`, `modelo-visual.spec.ts` |
| CSS até 145 KB por rota | `npm run check:css-budget` |
| Menu no Safari (WebKit) e no Firefox | job `menu-browsers` do Fokus Law Web CI |

Botões desativados ficam fora da medida de contraste, como a WCAG prevê.

**Diferença mantida em relação à referência:** no computador, a pessoa conectada aparece só no menu lateral, sem repetir no fim da barra superior.
