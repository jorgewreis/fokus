# REI-657: protótipo do módulo de Processos

Protótipo estático, com dados fictícios, de lista, cadastro por número CNJ e painel de detalhe: [rei-657-processos.html](rei-657-processos.html). O estado é escolhido pelo fragmento da URL (`#lista`, `#lista-display`, `#lista-vazia`, `#lista-carregando`, `#lista-erro`, `#cadastro`, `#cadastro-consultando`, `#cadastro-preenchido`, `#cadastro-sem-resultado`, `#cadastro-codigo`, `#cadastro-codigo-invalido`, `#cadastro-erro`, `#detalhe`, `#detalhe-vazio`, `#detalhe-restrito`, `#detalhe-semperm`, `#detalhe-reu-sem-cpf`). Capturas de cada estado, em largura de 1280 px e de 390 px, em [rei-657/](rei-657/).

**Aguarda a aprovação do Jorge.** A REI-658 só começa depois dela.

## Decisões do Jorge (07/12/2026)

1. Lista em tabela com indicador de novidade e menu "Display" para escolher colunas.
2. Cadastro com número CNJ e sigilo em seletor com os níveis padrão do CNJ, de 0 (Público) a 5 (Sigilo absoluto), com Público por padrão. Ao digitar um CNJ válido, o sistema consulta o DataJud e o DJEN em segundo plano e preenche classe e assuntos. Classe e assunto são sempre texto (span), nunca campo nem seletor; a entrada manual é só pelo código da tabela do CNJ, e o nome é resolvido e mostrado em texto (revisões de 07/12/2026, perguntas 5 e seguintes).
3. Detalhe em painel lateral aberto a partir da lista, com Consultas externas e tarefas vinculadas.
4. Réus não fazem parte do cadastro do processo: são adicionados depois, no detalhe, em qualquer quantidade. Cada réu exige nome e CPF válido, ou nome e identificação alternativa explícita quando o CPF não é conhecido (REI-666).
5. Protótipo em imagens estáticas geradas por captura de HTML.

## Critérios de comparação e validação

A implementação (REI-658 e REI-659) será conferida por captura, estado a estado, contra estas imagens, e os resultados vão para a descrição do PR.

| Critério | O que conferir |
|---|---|
| Layout | Barra superior de 56 px, navegação lateral de 232 px, conteúdo com largura máxima de 1120 px. Painel de detalhe fixo à direita, com 480 px. |
| Hierarquia | Título da página em `--text-xl`, títulos de seção em `--text-lg`, corpo em `--text-md`, legendas em `--text-sm`. Ação principal azul à direita do título. |
| Espaçamento | Múltiplos de 4 px. Células da tabela com 12 px por 16 px. Cartões com raio de 8 px. |
| Cores e tags | Paleta aprovada do Fokus Law (tokens `--law-*`): botão primário roxo `#3b1f5c` (hover `#2b1544`), fundo `#f6f5f1`, cards brancos com borda `#e6e3ea`, texto `#1e1a26`, destaque verde oliva claro. Tags com raio de 4 px, nunca 999 px. "Novidade" em verde oliva claro, "Restrito" em âmbar, "Público" neutro. |
| Estados | Lista: com dados, vazia, carregando, erro, menu Display. Cadastro: aguardando CNJ, CNJ inválido (botão desabilitado), consultando (esqueleto em classe e assuntos), preenchido pelo DataJud (campos bloqueados com selo) e sem resultado (campos em branco com o aviso de que a ausência não indica inexistência). Detalhe: com novidade, sem resultado, restrito e sem permissão. |
| Conteúdo obrigatório | Aviso de que a ausência de resultado não indica ausência de movimentação ou publicação; consulta restrita não é enviada; data da consulta e fonte sempre visíveis. |
| Responsivo | Abaixo de 720 px a navegação lateral some e o painel de detalhe ocupa a tela inteira. |
| Acessibilidade | Foco visível, painel com nome acessível, botão de fechar com rótulo. |

## Observação para a implementação

Mudanças que a REI-658 traz: o nome do réu sai do registro do processo e passa a uma tabela de réus (vários por processo; CPF guardado como HMAC mais os quatro últimos dígitos, como no vínculo da REI-535; sem CPF, identificação alternativa — REI-666); classe e assunto passam a ser guardados por código da tabela do CNJ, com o nome resolvido por tabela local; a fonte DataJud passa a devolver classe e assuntos; e é preciso uma consulta prévia ao CNJ digitado antes de salvar. Detalhes de migração entram no PR da implementação.

## Critério adicional: consulta concluída com sucesso (07/12/2026)

O cartão de Consultas externas ganha fundo verde oliva muito suave (#f4f6e6, borda #dfe5b8) quando ao menos uma fonte concluiu com entradas. A frase genérica "Resultado da fonte na data indicada" não aparece nesse caso. Em consulta vazia, falha ou em andamento a nota permanece, porque a ausência de resultado nunca pode ser lida como inexistência de movimentação. Todos os botões das barras de ação medem 32 px de altura, inclusive em largura estreita (390 px), onde o layout deixou de cortá-los.
