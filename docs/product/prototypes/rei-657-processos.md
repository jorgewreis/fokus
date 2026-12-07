# REI-657: protótipo do módulo de Processos

Protótipo estático, com dados fictícios, de lista, cadastro por número CNJ e painel de detalhe: [rei-657-processos.html](rei-657-processos.html). O estado é escolhido pelo fragmento da URL (`#lista`, `#lista-display`, `#lista-vazia`, `#lista-carregando`, `#lista-erro`, `#cadastro`, `#cadastro-consultando`, `#cadastro-preenchido`, `#cadastro-sem-resultado`, `#cadastro-erro`, `#detalhe`, `#detalhe-vazio`, `#detalhe-restrito`, `#detalhe-semperm`). Capturas de cada estado, em largura de 1280 px e de 390 px, em [rei-657/](rei-657/).

**Aguarda a aprovação do Jorge.** A REI-658 só começa depois dela.

## Decisões do Jorge (07/12/2026)

1. Lista em tabela com indicador de novidade e menu "Display" para escolher colunas.
2. Cadastro com número CNJ, nome do réu (opcional) e sigilo (público por padrão). Ao digitar um CNJ válido, o sistema já consulta o DataJud e o DJEN em segundo plano e preenche classe e assuntos em campos bloqueados para edição manual (revisão de 07/12/2026, pergunta 5).
3. Detalhe em painel lateral aberto a partir da lista, com Consultas externas e tarefas vinculadas.
4. Protótipo em imagens estáticas geradas por captura de HTML.

## Critérios de comparação e validação

A implementação (REI-658 e REI-659) será conferida por captura, estado a estado, contra estas imagens, e os resultados vão para a descrição do PR.

| Critério | O que conferir |
|---|---|
| Layout | Barra superior de 56 px, navegação lateral de 232 px, conteúdo com largura máxima de 1120 px. Painel de detalhe fixo à direita, com 480 px. |
| Hierarquia | Título da página em `--text-xl`, títulos de seção em `--text-lg`, corpo em `--text-md`, legendas em `--text-sm`. Ação principal azul à direita do título. |
| Espaçamento | Múltiplos de 4 px. Células da tabela com 12 px por 16 px. Cartões com raio de 8 px. |
| Cores e tags | Tokens do M3. Tags com raio de 4 px, nunca 999 px. "Novidade" em azul, "Restrito" em âmbar, "Público" neutro. |
| Estados | Lista: com dados, vazia, carregando, erro, menu Display. Cadastro: aguardando CNJ, CNJ inválido (botão desabilitado), consultando (esqueleto em classe e assuntos), preenchido pelo DataJud (campos bloqueados com selo) e sem resultado (campos em branco com o aviso de que a ausência não indica inexistência). Detalhe: com novidade, sem resultado, restrito e sem permissão. |
| Conteúdo obrigatório | Aviso de que a ausência de resultado não indica ausência de movimentação ou publicação; consulta restrita não é enviada; data da consulta e fonte sempre visíveis. |
| Responsivo | Abaixo de 720 px a navegação lateral some e o painel de detalhe ocupa a tela inteira. |
| Acessibilidade | Foco visível, painel com nome acessível, botão de fechar com rótulo. |

## Observação para a implementação

O nome do réu é opcional (decisão do Jorge, 07/12/2026). Hoje o contrato e o banco exigem o campo; a REI-658 inclui tornar o nome do réu opcional no contrato, na API e em migração, e exibir "Réu não informado" quando ausente.
