# REI-537 / REI-640: calendário de prazos

A visão **Calendário** usa a listagem de tarefas com `dueFrom` e `dueTo` (dias de `America/Bahia`,
inclusivos), a mesma busca e os mesmos filtros; o sigilo continua aplicado no servidor. Há visão
mensal e semanal, semanas de domingo a sábado, prazos em dias corridos, e o título abre o mesmo
painel da lista. Até 500 tarefas por período; acima disso a tela avisa.

## Apresentação (REI-640)

- Distinção textual de **vencida**, **vence hoje** e **futuro** (mais **encerrada**), visível no
  chip e no nome acessível — não só cor ou símbolo.
- Alternativa em **lista** (agenda do período), com a mesma seleção sincronizada da grade.
- Datas com `<time datetime>` e rótulo longo (dia da semana + ano); dias fora do mês e “hoje”
  anunciados.
- Navegação por teclado na grade (setas, Home/End, PageUp/PageDown) com foco móvel nos dias.
- Nota fixa: prazo gerencial em dias corridos, sem efeito processual.

A lógica pura fica em `task-calendar-model.ts`.

## Pendências

- A issue REI-537 pedia que a antecedência de "próximo" fosse decidida antes da construção. Como a
  decisão não foi tomada, a tela deixa cada pessoa escolher (1 a 15 dias, padrão 3, guardado no
  navegador) só para o destaque visual de futuros próximos. Nada no servidor depende desse valor.
- A construção inicial seguiu o protótipo da REI-536; a evolução REI-640 segue a direção visual
  aprovada na REI-623.
