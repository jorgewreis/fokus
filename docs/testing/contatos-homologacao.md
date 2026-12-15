# Roteiro de homologação do módulo Gestão de Contatos

Execute com três contas: servidor, chefia e administrador. Anote em cada linha "ok" ou o defeito. Os testes automáticos (`people.test`, `people.integration.test`, `process-people.test`, `person-format.test`, `modules.test` e os e2e `people`, `processes`, `menu-plano`, `inicio`) cobrem o comportamento básico com dados fictícios; este roteiro confere o ambiente real.

| # | Perfil | Passo | Resultado esperado | Resultado obtido |
|---|---|---|---|---|
| 1 | servidor | Abrir o menu | módulo "Gestão de Contatos" com Painel e Contatos; botão "Nova pessoa" visível | |
| 2 | servidor | Painel | quatro cartões e a contagem por papel; números batem com a lista | |
| 3 | servidor | Contatos: buscar por parte do nome, por `%` e por `_` | busca trata `%` e `_` como texto | |
| 4 | servidor | Filtrar por pessoa física e jurídica | lista e contagem acompanham o filtro | |
| 5 | servidor | Cadastrar pessoa física com CPF inválido | recusa com aviso no campo | |
| 6 | servidor | Cadastrar pessoa com data de nascimento de hoje ou futura | recusa; só datas anteriores a hoje (por exemplo 1950) são aceitas | |
| 7 | servidor | Telefone `(10) 99999-0000` | recusa: DDD inexistente | |
| 8 | servidor | Telefone fixo marcado como Celular | recusa, indicando a categoria certa | |
| 9 | servidor | Dois telefones e dois canais WhatsApp; trocar o principal | só um principal em cada lista | |
| 10 | servidor | WhatsApp com número fixo | recusa; aviso de que não há envio de mensagens | |
| 11 | servidor | Cadastrar pessoa com nome já existente | aviso de nome repetido; "Cadastrar mesmo assim" conclui | |
| 12 | chefia | Auditoria do passo 11 | evento com `duplicateNameConfirmed`, sem nome nem documento | |
| 13 | servidor | Cadastrar CPF que já pertence a outra pessoa | recusa com mensagem clara | |
| 14 | chefia e servidor | Abrir a ficha de pessoa vinculada a processo aberto e a processo sigiloso grau 3 | chefia vê ambos; o vínculo sigiloso fica fora da ficha e dos totais por papel do servidor sem inclusão | |
| 15 | chefia | Abrir a ficha de pessoa vinculada a processo | não há botão "Excluir pessoa" | |
| 16 | chefia | Pessoa sem vínculo: Excluir pessoa e confirmar | some da lista; Auditoria registra `person.deleted` | |
| 16a | administrador | Abrir a mesma ficha com uma concessão de `person.delete` | sem botão de exclusão; a API responde 403 tanto para contato vinculado quanto para contato sem vínculos | |
| 17 | servidor | Abrir ficha de pessoa sem vínculo | sem botão de exclusão | |
| 18 | administrador | Módulo fora do plano | esmaecido com ícone e aviso; rotas respondem 403 `module_not_in_plan` | |
| 19 | qualquer | Tela de 360 px e só teclado | tudo alcançável, rótulos legíveis; Esc não fecha a ficha enquanto salva | |
| 20 | qualquer | Painel geral | cartões de pessoas com o nome "Contatos" | |
