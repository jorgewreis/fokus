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

No celular, a matriz mostra um perfil por vez, escolhido nos botões do alto. **Últimas alterações** conta, em português e com o nome da pessoa e do perfil, o que mudou em acessos e perfis; o histórico completo fica em Auditoria.

## Distribuição
Explica como as tarefas são distribuídas e mostra quantas tarefas abertas cada pessoa tem. A tarefa que o modelo entrega a um setor vai para quem teve menos pontos nos últimos 30 dias; no sorteio, vai para quem tem menos tarefas abertas. Quem está afastado na Agenda fica de fora dos dois.

## Integrações
Mostra a fila de consultas ao DataJud e ao DJEN e as tabelas do CNJ em uso. Quando uma consulta falha em todas as tentativas, aparece o botão "Tentar de novo".

## Setores
Fica em Sistema > Setores, para quem tem a permissão de gerir o catálogo de processos (`process.catalog.manage`, separada da de catálogo de Expedições). Define os setores onde o processo fica (por exemplo, Gabinete e Cartório), os servidores de cada setor (um setor por servidor) o setor inicial dos processos e o setor de destino de cada ato que move o processo. Detalhes de uso em [Processos](processos-manual.md#setores).

## Agenda
Reúne os feriados, os dias sem expediente e a escala de afastamentos. Todos consultam. A chefia cadastra eventos e afastamentos. O motivo e a observação de um afastamento só aparecem para quem tem a permissão específica (magistrada e chefia); os demais veem apenas o nome e o período. O botão "Carregar feriados nacionais" lança os feriados nacionais do ano para conferência. Feriados estaduais, municipais e o recesso forense são lançados à mão pela chefia.

**Os prazos só ficam suspensos nos dias registrados na Agenda.** O sistema não aplica sozinho a suspensão de 20 de dezembro a 20 de janeiro (CPC, art. 220; CPP, art. 798-A). Em "Carregar feriados nacionais", marque os dois períodos, depois de conferir o regimento: **Recesso forense**, de 20 de dezembro a 6 de janeiro, sem expediente; e **Prazos suspensos, com expediente**, de 7 a 20 de janeiro. Eles entram mesmo se o recesso já tiver começado.

Com o recesso registrado, a contagem para nele e continua depois, em dias úteis e em dias corridos. Um prazo criminal de 10 dias que começa em 15 de dezembro conta quatro dias antes e seis depois, e vence em 26 de janeiro. Feriado comum não interrompe o prazo em dias corridos: só leva o vencimento ao dia seguinte.

**Alguns prazos correm no recesso** (CPP, art. 798-A): os do processo com **réu preso**, com a prioridade **Violência doméstica** ou de medidas protetivas da Lei Maria da Penha, e os do processo em que o juiz declarou a urgência, marcado na ficha em **Prazos no recesso**. Preso só em outro processo não conta. Quando a prisão, a prioridade ou a marca muda, as tarefas abertas do processo são recontadas.

Ao salvar um evento, são recontadas as tarefas abertas cujo prazo foi contado em dias. O prazo marcado à mão não é recontado: na tarefa avulsa, fica como está; na tarefa de expedição, só passa ao dia seguinte em que o prazo corre.

A Agenda é a fonte única de dias úteis da unidade: os prazos das tarefas, a escalada de prioridade e as substituições leem dela.

## Unidade
Mostra os dados da unidade (enviados pelo portal do Fokus Cloud) e as três políticas: "Permitir trocar o responsável da tarefa", "Exigir confirmação ao trocar o responsável" e "Substituto pode distribuir tarefas". Quem tem a permissão de gerir políticas liga e desliga; cada mudança vai para a Auditoria. O botão "Gerenciar no portal" abre o Cloud, onde os dados são editados. Endereço, cidade, contato e nome público aparecem como "não informado" até o Cloud passar a guardá-los.

### Competências da unidade
Os módulos são os mesmos para todas as varas; cada competência acrescenta o que é próprio dela. A vara que acumula funções importa mais de uma. Hoje estão prontas:

| Competência | Prazos | O que acrescenta | Listas de controle |
| --- | --- | --- | --- |
| **Vara Criminal** | Dias corridos | Imputações, prescrição e leis penais | Réus presos, Monitoramento eletrônico, Medidas protetivas, Transações penais, Suspensões condicionais, Comparecimento periódico, Suspensos por citação em edital |
| **Tribunal do Júri** | Dias corridos | Imputações, prescrição e leis penais | Réus presos, Monitoramento eletrônico, Comparecimento periódico, Suspensos por citação em edital, Pronunciados à espera do plenário |
| **Execução Penal** | Dias corridos | A parte é chamada de Apenado | Monitoramento eletrônico, Benefícios da execução a vencer, Penas em meio aberto |
| **Juizado Especial Criminal** | Dias corridos | Imputações, prescrição e leis penais | Transações penais, Suspensões condicionais |
| **Juizado Especial Cível** | Dias úteis | Autor e Réu, sem situação prisional | Acordos em cumprimento |
| **Vara Cível** | Dias úteis | Autor e Réu, sem situação prisional | Processos suspensos, Execuções sem devedor ou bens |
| **Família e Sucessões** | Dias úteis | Nomes próprios do inventário e da interdição | Processos suspensos, Execuções sem devedor ou bens, Prisões civis por alimentos, Curatelas em curso, Inventários em curso |
| **Fazenda Pública** | Dias úteis | Impetrante e Impetrado no mandado de segurança | Processos suspensos, Execuções fiscais suspensas, Requisições de pagamento |
| **Juizado Especial da Fazenda Pública** | Dias úteis | Autor e Réu, sem situação prisional | Acordos em cumprimento, Requisições de pagamento |
| **Infância e Juventude** | Dias corridos | Adolescente, no ato infracional; Requerente e Requerido, no cível | Crianças e adolescentes acolhidos, Internações provisórias, Medidas socioeducativas em execução, Estágios de convivência |

Cada uma sugere também **modelos de expedição**, na tela Modelos, agrupados pela etapa do rito: prisão e urgência, citação, audiência, Júri, sentença e recursos, cumprimento, incidentes e cartas. A nota de cada sugestão diz os prazos da lei; os dias das tarefas internas são proposta, que a unidade ajusta. Se a unidade já tem um modelo com o mesmo nome, a sugestão não aparece.

O sistema **não calcula benefício da execução nem a prescrição da pena aplicada**: as datas vêm do cálculo da pena, feito no sistema oficial, e a revisão mensal da lista lembra a unidade de conferi-las. O prazo em dobro da Defensoria, do ente público e do Ministério Público é contado na tarefa marcada como deles (manual de Expedições). Nas requisições de pagamento, o modelo conta dias úteis; confira no calendário os 2 meses ou os 60 dias que a lei fixa.

A administração, a chefia e a magistrada (permissão **Importar e remover competências**, que não pode ser dada a outro perfil) importam e removem quando quiserem. Antes de confirmar, a tela mostra o que muda e o que fica. A quantidade de processos aparece só para quem lê todos os graus de sigilo. Cada mudança vai para a Auditoria.

**Remover não apaga nem arquiva nada.** Expedições, documentos, numeração, histórico e listas da unidade continuam como estão. O processo que já tem imputação segue com a prescrição acompanhada e pode receber outras; o que não tem deixa de receber. Importar de novo devolve tudo. A unidade nova começa sem competência e usa só o que é comum a todas até importar a sua; a primeira importada passa a valer para os processos já cadastrados sem nenhuma.

## Assinatura
Mostra o plano, a situação, a validade e os módulos contratados, em consulta. Só o administrador vê esta tela. Há aviso quando faltam 30 dias ou menos. A contratação e a troca de plano são feitas no portal ("Gerenciar no portal").

## Auditoria
Duas abas: "Alterações da unidade" (acessos, perfis, substitutos, agenda, afastamentos e políticas, com filtros de período, autor, pessoa e assunto, e exportação em CSV) e "Expedições e tarefas". O texto de cada evento é redigido em português e nunca traz o motivo de um afastamento. Ainda não há o assunto "assinatura", porque a auditoria exige um autor lotado na unidade e as mudanças de assinatura nascem no Cloud.

## Regras do menu
Link de tela que a pessoa não pode abrir fica oculto. Módulo fora do plano da unidade aparece esmaecido no trilho com o ícone de informação e um aviso, também acessível por teclado, dizendo em que plano está disponível e que pode ser contratado pelo painel administrativo.
