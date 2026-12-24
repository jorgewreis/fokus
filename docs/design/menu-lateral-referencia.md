# Menu lateral do Fokus Law — referência aprovada

> **Vigente desde 22/12/2026.** O menu é de vidro neutro com contorno neon, nos temas claro (padrão) e escuro. O menu roxo descrito em "Histórico" foi substituído por decisões de Jorge de 19 a 22/12/2026.

## Referência vigente

- **Cores, raios, tipografia e marca:** [04 Guia visual Fokus Law](https://linear.app/reis-developer/document/04-guia-visual-fokus-law-referencia-uiiliasmiah000-b1d3255fc332), seção "Dois temas".
- **Decisões e escopo:** épicas [REI-875](https://linear.app/reis-developer/issue/REI-875) (menu) e [REI-885](https://linear.app/reis-developer/issue/REI-885) (modelo visual). Tema claro aprovado na [REI-887](https://linear.app/reis-developer/issue/REI-887).
- **Código:** `apps/law-web/app/navigation/`.

## Composição

| Elemento | Claro | Escuro |
|---|---|---|
| Vidro | neutro, sem cor própria; o fundo da página aparece por trás | translúcido azulado |
| Contorno neon | roxo claro, uma cor só (REI-929; antes, verde-piscina e violeta) | o mesmo roxo claro (antes, ciano e violeta) |
| Entrada, luz e reflexo | sim | sim |
| Inclinação 3D conforme a distância do mouse | não | sim |
| Fumaça e partículas ao redor | não | sim |

- Marca em Bebas Neue no alto, com o símbolo oficial; cartão da pessoa logo abaixo; módulos em linhas que se expandem, um de cada vez.
- O item atual tem LED e pílula. O selo de Expedições mostra os prazos do dia ou, se não houver, os dos próximos 5 dias.
- A esfera de vidro na base recolhe o menu em um trilho de ícones; a escolha continua valendo depois de recarregar.
- No celular, o menu abre como gaveta.
- Barra superior e cartões usam a mesma composição, alinhados ao menu no topo e na base ([REI-921](https://linear.app/reis-developer/issue/REI-921)).

## Regras que não mudam

- Dados do cartão vêm da sessão; páginas, permissões e módulos vêm do catálogo.
- Texto com contraste de 4,5:1 ou mais em qualquer ponto da luz, foco de teclado visível e nenhuma função perdida para quem pede menos movimento.

## Histórico: menu roxo (substituído em 22/12/2026)

Referência visual aprovada por Jorge: [imagem do menu](referencias/menu-lateral-aprovado.png). Substitui a direção visual C1 do menu desktop. A imagem é uma referência de aparência, com nome e fotografia ilustrativos.

### Composição

- Uma coluna lateral estreita e alta, aproximadamente 300 px em desktop, com fundo roxo profundo e vidro translúcido.
- Marca Fokus Law em Bebas Neue no topo. Navegação usa Google Sans, ícones de traço uniforme e espaçamento consistente.
- Módulos em linhas expansíveis; abrir um módulo recolhe o que estava aberto; o módulo da página atual recebe iluminação violeta discreta. As páginas internas ficam recuadas e ligadas visualmente ao módulo.
- Página ativa com fundo violeta vivo em degradê, texto claro e contorno luminoso. Brilho lento e contínuo percorre seu destaque.
- Ação principal em oliva aparece junto às páginas do módulo. Permissões, módulos do plano e destinos continuam vindos do catálogo existente.
- Lista rolável com indicador fino. Perfil fixo no rodapé, com avatar, nome, perfil e unidade disponíveis na sessão; usar iniciais quando não houver fotografia.
- Um foco de luz suave se desloca lentamente pelo fundo. Respeitar a preferência de movimento reduzido do sistema; manter contraste, foco de teclado e estado ativo visível sem animação.

### Adaptação funcional

Os dados do cartão são reais da sessão, sem nome, cargo ou imagem fixos. Módulos indisponíveis permanecem identificados e desabilitados. Navegação móvel, seleção de perfil, notificações, autenticação e regras de acesso mantêm seus comportamentos existentes. Validar desktop, dimensões reduzidas, teclado, leitor de tela e comparação visual antes da entrega.
