# Manual do módulo Gestão do Sistema (Fokus Law)

Este manual descreve, em linguagem de cartório, o que cada tela do módulo Gestão do Sistema mostra e quem pode fazer o quê. O módulo abre direto em Usuários e não tem Painel. Um link só aparece no menu para quem pode abrir a tela correspondente.

## Usuários
Lista as pessoas da unidade com perfil, situação e substituições. Quem tem permissão de leitura de perfis consulta; o administrador altera. As substituições (quem responde por quem, e por quanto tempo) são cadastradas aqui. Uma pessoa afastada na Agenda não pode ser indicada como substituta no período do afastamento.

### Convidar pessoa e Cadastrar pessoa
Dois botões na tela Usuários, visíveis só para a chefia e o administrador. A conta de acesso é sempre criada e validada pelo Fokus Cloud; o Law apenas pede, em nome de quem está logado, e o Cloud confere de novo a permissão.
- **Convidar pessoa** (`/sistema/usuarios/convidar`): informa e-mail e perfil, para quem **já tem conta**. Sem conta, o sistema orienta a usar Cadastrar.
- **Cadastrar pessoa** (`/sistema/usuarios/cadastrar`): informa nome, CPF (com máscara e conferência dos dígitos), e-mail e perfil. A pessoa recebe um e-mail com o link para criar a senha, válido por 1 dia. Se já houver conta com o CPF, o nome e o e-mail precisam ser iguais.
- Só dá para atribuir perfis que o próprio usuário pode atribuir.
- Se o Law não estiver ligado ao Cloud (configuração ausente), os botões ficam ocultos e a rota responde 503 (serviço indisponível).
- Cada convite ou cadastro vai para a Auditoria, com o e-mail mascarado e sem o CPF.
- Um convite ainda não aceito aparece na lista como **Convite pendente**, com a data de envio e quem convidou, **sem dar acesso**; passa a Ativo quando a lotação chega do Cloud. Não há reenvio automático: um novo convite é uma nova ação.

## Perfis
Mostra a matriz de permissões de cada perfil. Somente o administrador altera a matriz. As permissões reservadas (gerir perfis, políticas da unidade, assinatura) só podem ser concedidas ao perfil administrador, e o motivo dos afastamentos só à magistrada e à chefia.

## Setores
Fica em Sistema > Setores, para quem tem a permissão de gerir o catálogo de processos (`process.catalog.manage`, separada da de catálogo de Expedições). Define os setores onde o processo fica (por exemplo, Gabinete e Cartório), os servidores de cada setor (um setor por servidor) o setor inicial dos processos e o setor de destino de cada ato que move o processo. Detalhes de uso em [Processos](processos-manual.md#setores).

## Agenda
Reúne os feriados, os dias sem expediente e a escala de afastamentos. Todos consultam. A chefia cadastra eventos e afastamentos. O motivo e a observação de um afastamento só aparecem para quem tem a permissão específica (magistrada e chefia); os demais veem apenas o nome e o período. O botão "Carregar feriados nacionais" lança os feriados nacionais do ano para conferência. Feriados estaduais, municipais e o recesso forense são lançados à mão pela chefia.

A Agenda é a fonte única de dias úteis da unidade: os prazos das tarefas, a escalada de prioridade e as substituições leem dela.

## Unidade
Mostra os dados da unidade (enviados pelo portal do Fokus Cloud) e as três políticas: "Permitir trocar o responsável da tarefa", "Exigir confirmação ao trocar o responsável" e "Substituto pode distribuir tarefas". Quem tem a permissão de gerir políticas liga e desliga; cada mudança vai para a Auditoria. O botão "Gerenciar no portal" abre o Cloud, onde os dados são editados. Endereço, cidade, contato e nome público aparecem como "não informado" até o Cloud passar a guardá-los.

### Competências da unidade
Os módulos são os mesmos para todas as varas; cada competência acrescenta o que é próprio dela. Hoje estão prontas **Vara Criminal**, **Tribunal do Júri**, **Execução Penal**, **Juizado Especial Criminal** e **Juizado Especial Cível**. A primeira traz a aba Imputações, o controle de prescrição, as leis penais acompanhadas e os modelos de lista Réus presos, Monitoramento eletrônico, Medidas protetivas, Transações penais em cumprimento e Suspensões condicionais do processo, além de oito modelos de expedição sugeridos: custódia, medidas protetivas, edital, intimação da sentença, comunicação da condenação, baixa no órgão de identificação e cartas precatórias expedida e recebida. O Juizado Especial Criminal traz os mesmos controles, as duas últimas listas e quatro modelos de expedição sugeridos: audiência preliminar, transação penal, suspensão condicional do processo e extinção da punibilidade. O Juizado Especial Cível conta os prazos em dias úteis e traz a lista Acordos em cumprimento e cinco modelos de expedição sugeridos: citação e audiência de conciliação, acordo, recurso à turma recursal, cumprimento de sentença e penhora, e extinção por falta de devedor ou de bens.

O **Tribunal do Júri** traz a aba Imputações e a prescrição, as listas Réus presos, Monitoramento eletrônico e Pronunciados à espera do plenário, e cinco modelos próprios: citação e resposta, intimação da pronúncia, preparação para o plenário, sessão de julgamento e providências depois do plenário. Recebe também os modelos da vara criminal que lhe servem, como custódia, edital e cartas precatórias.

A **Execução Penal** chama a parte de Apenado e traz as listas Monitoramento eletrônico, Benefícios da execução a vencer e Penas em meio aberto, e sete modelos próprios: início da execução, progressão ou livramento, remição, falta grave, pena restritiva, multa e extinção da pena. O sistema **não calcula benefício nem a prescrição da pena aplicada**: as datas vêm do cálculo da pena, feito no sistema oficial, e a revisão mensal da lista lembra a unidade de conferi-las.

A vara que acumula funções importa mais de uma. As demais competências aparecem como **Em preparação**.

A administração, a chefia e a magistrada (permissão **Importar e remover competências**, que não pode ser dada a outro perfil) importam e removem quando quiserem. Antes de confirmar, a tela mostra o que muda e o que fica. A quantidade de processos aparece só para quem lê todos os graus de sigilo. Cada mudança vai para a Auditoria.

**Remover não apaga nem arquiva nada.** Expedições, documentos, numeração, histórico e listas da unidade continuam como estão. O processo que já tem imputação segue com a prescrição acompanhada e pode receber outras; o que não tem deixa de receber. Importar de novo devolve tudo. A unidade nova começa sem competência e usa só o que é comum a todas até importar a sua; a primeira importada passa a valer para os processos já cadastrados sem nenhuma.

## Assinatura
Mostra o plano, a situação, a validade e os módulos contratados, em consulta. Só o administrador vê esta tela. Há aviso quando faltam 30 dias ou menos. A contratação e a troca de plano são feitas no portal ("Gerenciar no portal").

## Auditoria
Duas abas: "Alterações da unidade" (acessos, perfis, substitutos, agenda, afastamentos e políticas, com filtros de período, autor, pessoa e assunto, e exportação em CSV) e "Expedições e tarefas". O texto de cada evento é redigido em português e nunca traz o motivo de um afastamento. Ainda não há o assunto "assinatura", porque a auditoria exige um autor lotado na unidade e as mudanças de assinatura nascem no Cloud.

## Regras do menu
Link de tela que a pessoa não pode abrir fica oculto. Módulo fora do plano da unidade aparece esmaecido no trilho com o ícone de informação e um aviso, também acessível por teclado, dizendo em que plano está disponível e que pode ser contratado pelo painel administrativo.
