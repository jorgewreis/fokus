# Roteiro de homologação do módulo Gestão de Expedições

Execute com três contas: servidor, chefia e administrador. Anote em cada linha "ok" ou o defeito. Os testes automáticos (`apps/law-web/e2e/new-expedition.spec.ts`, `expedition-view.spec.ts`, `new-task.spec.ts`, `board.spec.ts`, `calendar.spec.ts`, `expedition-options.spec.ts` e `restricted-items.spec.ts`) cobrem o comportamento básico com dados fictícios; este roteiro confere o ambiente real. Use somente dados sintéticos.

| # | Perfil | Passo | Resultado esperado | Resultado obtido |
|---|---|---|---|---|
| 1 | servidor | Abrir Gestão de Expedições | Painel, Tarefas e expedições, Quadro, Calendário e Relatórios; sem Configuração | |
| 2 | chefia | Abrir Gestão de Expedições | inclui Configuração e Nova expedição | |
| 3 | chefia | Nova expedição a partir de modelo, com processo CNJ sintético e duas tarefas | a expedição e as tarefas aparecem na lista | |
| 4 | chefia | Nova expedição com prazo no feriado cadastrado na Agenda | vencimento passa ao próximo dia útil | |
| 5 | servidor | Tarefas e expedições: alternar entre Tarefas e Expedições | as duas visões carregam; contadores batem | |
| 6 | servidor | Quadro: mover uma tarefa para a etapa seguinte | a etapa muda e consta no histórico | |
| 7 | servidor | Calendário: abrir uma tarefa pelo dia do prazo | abre o detalhe da tarefa | |
| 8 | chefia | Concluir a primeira tarefa e depois a segunda | a expedição passa a em andamento e, ao fim, a concluída | |
| 9 | chefia | Cancelar a última tarefa aberta | a expedição se conclui | |
| 10 | chefia | Incluir tarefa em expedição encerrada | recusa com aviso | |
| 11 | servidor | Procurar expedição de processo restrito sem acesso | não aparece em lista, busca nem contadores | |
| 12 | chefia | Indicar responsável afastado na Agenda | recusa ou aviso conforme a política | |
| 13 | servidor | Digitar /expedicoes/configuracao/modelos | acesso negado, sem dados | |
| 14 | chefia | Configuração: abrir Modelos, Espaços e etapas, Hierarquia e Origem | as quatro telas abrem; a mudança consta na Auditoria | |
| 15 | qualquer | Tela de 360 px e só teclado | tudo alcançável, rótulos legíveis | |
| 16 | administrador | Módulo fora do plano | esmaecido com ícone e aviso ao passar o mouse e ao focar | |
