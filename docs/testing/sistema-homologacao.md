# Roteiro de homologação do módulo Gestão do Sistema

Execute com três contas: servidor, chefia e administrador. Anote em cada linha "ok" ou o defeito. Os testes automáticos (`e2e/sistema-perfis.spec.ts`, `agenda`, `unidade`, `assinatura`, `audit`, `menu-plano`) já cobrem o comportamento básico com dados fictícios; este roteiro confere o ambiente real.

| # | Perfil | Passo | Resultado esperado | Resultado obtido |
|---|---|---|---|---|
| 1 | servidor | Abrir Gestão do Sistema | menu com Agenda e Unidade apenas | |
| 2 | chefia | Abrir Gestão do Sistema | Usuários, Perfis, Agenda, Unidade, Auditoria; sem Assinatura | |
| 3 | administrador | Abrir Gestão do Sistema | os seis links | |
| 4 | chefia | Agenda: lançar feriado municipal e um afastamento com motivo | aparecem no mês e na escala | |
| 5 | servidor | Agenda: abrir o afastamento | nome e período, sem tipo nem motivo | |
| 6 | chefia | Criar tarefa com prazo vencendo no feriado | vencimento passa ao próximo dia útil | |
| 7 | chefia | Usuários: indicar substituta afastada | recusa com aviso | |
| 8 | administrador | Unidade: ligar e desligar uma política | muda e consta na Auditoria | |
| 9 | administrador | Assinatura | plano, validade, módulos; "Gerenciar no portal" abre o Cloud | |
| 10 | chefia | Auditoria: filtrar por assunto Agenda e exportar CSV | linhas sem o motivo do afastamento | |
| 11 | servidor | Digitar /sistema/auditoria | acesso negado, sem dados | |
| 12 | qualquer | Tela de 360 px e só teclado | tudo alcançável, rótulos legíveis | |
| 13 | administrador | Módulo fora do plano | esmaecido com ícone e aviso ao passar o mouse e ao focar | |
| 14 | chefia | Usuários: Convidar pessoa com e-mail de conta existente e um perfil | confirmação de envio; aparece como Convite pendente, sem acesso | |
| 15 | chefia | Usuários: Cadastrar pessoa com CPF inválido | recusa com mensagem clara; o CPF não aparece em nenhum registro | |
| 16 | chefia | Usuários: Cadastrar pessoa com dados válidos | e-mail com link de 1 dia; o convite consta na Auditoria sem CPF | |
| 17 | servidor | Usuários | os botões Convidar e Cadastrar não aparecem | |
| 18 | chefia | Sistema > Setores | a tela abre para quem tem a permissão; servidor recebe acesso negado | |
