# REI-537: calendário de prazos

A visão **Calendário** usa a listagem de tarefas com `dueFrom` e `dueTo` (dias de `America/Bahia`,
inclusivos), a mesma busca e os mesmos filtros; o sigilo continua aplicado no servidor. Há visão
mensal e semanal, semanas de domingo a sábado, prazos em dias corridos, e o título abre o mesmo
painel da lista. Até 500 tarefas por período; acima disso a tela avisa.

Vencidas, próximas e encerradas têm marca e texto próprios, não só cor.

## Pendências

- A issue pede que a antecedência de "próximo" seja decidida antes da construção. Como a decisão não
  foi tomada, a tela deixa cada pessoa escolher (1 a 15 dias, padrão 3, guardado no navegador).
  Nada no servidor depende desse valor.
- A construção seguiu o protótipo da REI-536, ainda sem aprovação registrada.
