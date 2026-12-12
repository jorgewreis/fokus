# Roteiro de homologação do módulo Gestão de Processos

Execute com três contas: servidor, chefia e administrador (e uma conta sem acesso ao processo restrito, para o passo 12). Anote em cada linha "ok" ou o defeito. Os testes automáticos (`apps/law-web/e2e/processes.spec.ts` e `sectors.spec.ts`; `apps/law-api/test/people.test.ts` e `process-people.test.ts`) cobrem o comportamento básico com dados fictícios; este roteiro confere o ambiente real. Use somente dados sintéticos.

| # | Perfil | Passo | Resultado esperado | Resultado obtido |
|---|---|---|---|---|
| 1 | servidor | Abrir Gestão de Processos | menu com Painel e Acervo; sem Setores | |
| 2 | chefia | Abrir Gestão de Processos | Painel, Acervo e Cadastrar processo; Setores em Sistema | |
| 3 | chefia | Painel | quatro indicadores com números coerentes com o Acervo | |
| 4 | chefia | Cadastrar processo com número CNJ sintético e prioridade legal | aparece no Acervo com a prioridade | |
| 5 | servidor | Acervo: filtrar por classe, setor e prioridade e limpar | a lista muda em todas as páginas e volta inteira ao limpar | |
| 6 | servidor | Acervo: Display, desmarcar duas colunas | as colunas somem da tabela; ao recarregar, voltam todas | |
| 7 | servidor | Abrir um processo e copiar o endereço (?cnj=) em outra aba | a outra aba abre o mesmo card | |
| 8 | servidor | Card: apertar Escape | o card fecha e o foco volta à linha | |
| 9 | chefia | Card, aba Dados: corrigir o sigilo e uma prioridade legal | o valor muda e consta na Auditoria | |
| 10 | chefia | Aba Pessoas: buscar dois homônimos | cada um aparece com documento mascarado e cidade diferentes; nenhum documento inteiro na tela | |
| 11 | chefia | Aba Pessoas: vincular como Vítima, depois alterar para Testemunha da acusação | o papel muda; um só papel por pessoa | |
| 12 | sem acesso | Digitar o endereço de um processo restrito | acesso negado ou "não encontrado", sem dados | |
| 13 | chefia | Aba Pessoas: vincular pessoa sem CPF com documento provisório | aceita; sem o provisório, recusa | |
| 14 | chefia | Unidade sem o adicional Réus: abrir Vincular pessoa | o papel Réu não aparece | |
| 15 | chefia | Aba Tarefas | só as tarefas daquele número | |
| 16 | chefia | Sistema > Setores: criar um ato que move para o Cartório | o processo muda de setor ao receber o ato | |
| 17 | servidor | Digitar /sistema/setores | acesso negado | |
| 18 | qualquer | Tela de 360 px e só teclado (Tab não sai do card; Escape fecha) | tudo alcançável, rótulos legíveis | |
| 19 | administrador | Módulo fora do plano | esmaecido com ícone e aviso ao passar o mouse e ao focar | |
