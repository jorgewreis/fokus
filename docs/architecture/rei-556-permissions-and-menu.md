# REI-556: ordenação, permissões e menu

## O que já estava conectado

- Ordenação pela pontuação da REI-550, com os critérios de cada tarefa visíveis na listagem.
- Sigilo aplicado no servidor em linhas, busca, totais, contadores e páginas (teste de integração
  por perfil).
- Ações na tela conforme a permissão: alocação manual só para quem tem `work.assign`.

## O que esta entrega acrescenta

- No Fokus Law, o item "Gestão de Expedições" só aparece para quem tem `work.read` e a unidade com o
  módulo ativo. Os demais itens e a ordem não mudam; "Pessoas e permissões" segue visível a quem tem
  sessão, como entregue na REI-499.
- Testes de ponta a ponta com um perfil de cada tipo sobre um processo sintético identificado, sem
  nenhuma escrita.

## Pendente de decisão

O item no menu do sistema atual (área própria entre Cartório e Gabinete) não foi construído: a issue
exige confirmar antes a forma de inclusão. Nenhum arquivo do sistema legado foi alterado.
