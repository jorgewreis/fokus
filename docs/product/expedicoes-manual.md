# Manual do módulo Gestão de Expedições (Fokus Law)

Este manual descreve, em linguagem de cartório, o que cada tela do módulo Gestão de Expedições mostra e quem pode fazer o quê. Uma **expedição** é uma determinação do processo (por exemplo, intimar uma parte) e se divide em uma ou mais **tarefas**, cada uma com responsável e prazo. A expedição sempre pertence a um processo, então o módulo exige o módulo Processos habilitado. Um link só aparece no menu para quem pode abrir a tela correspondente.

## Painel
Visão geral do trabalho da unidade, com as tarefas abertas, vencidas, com prazo próximo e concluídas. Quem lê o trabalho (`work.read`) vê o Painel.

## Tarefas e expedições
A tela alterna entre **Tarefas** e **Expedições** e tem três visões da mesma lista: **Lista**, **Quadro** (colunas por etapa) e **Calendário** (pelo prazo).

- **Expedições:** uma linha por expedição visível, com processo, determinação, documento com o número gerado, origem, prioridade, etapa em que está (número, total e a tarefa da vez), situação, andamento, tarefas vencidas, vencendo hoje, responsáveis a confirmar e próximo prazo. No celular, cada expedição e cada tarefa é um cartão, sem rolagem para o lado. Filtros por busca, "minhas", prazo, pendência, etapa e prioridade; ordenação por atenção (padrão), prazo ou criação.
- **Tarefas:** agrupadas pela expedição, ordenadas pela pontuação de prioridade da unidade ou pelo prazo.
- O sigilo do processo vale dentro de cada consulta: linhas, busca, totais e contadores nunca revelam itens de processo que o perfil não vê.
- **Concluídas e canceladas ficam ocultas** em todas as visões. Para vê-las, use **Filtros > Mostrar concluídas**. Escolher uma etapa no filtro mostra o que há nela, e quem chega por uma busca já vê tudo.
- A escolha de colunas, densidade e largura fica no navegador; os filtros não ficam guardados.

## Nova expedição e nova tarefa
Em painéis laterais sobre a lista: **Nova expedição** a partir de um modelo e **Nova tarefa avulsa**. A expedição exige o número do processo, o ato de origem, a prioridade operacional, o título da determinação e uma ou mais tarefas com responsável ativo e prazo. O responsável precisa ter atribuição na unidade; indicar a pessoa exige a permissão de atribuir (`work.assign`). O prazo de cada tarefa é contado como o modelo de tarefa mandar, em dias úteis ou corridos, tanto na expedição quanto na tarefa avulsa, pela Agenda da unidade. Nome e prazo vêm sempre do modelo de tarefa atual: se ele mudar, as próximas expedições já seguem a mudança, e as abertas continuam como nasceram. Um modelo de tarefa usado por um modelo de expedição ativo não pode ser arquivado. A tarefa incluída depois em uma expedição aberta também vem sempre de um modelo de tarefa.

## Detalhe da tarefa e da expedição
Mostra os dados do processo (para quem tem `process.read`), a edição, o cancelamento e o histórico de etapas. Dá para incluir nova tarefa em expedição aberta; em expedição encerrada, a inclusão é recusada.

## Como a situação da expedição muda
- A primeira tarefa iniciada ou concluída põe a expedição em andamento.
- Quando não restam tarefas abertas (concluídas ou canceladas), a expedição se conclui.
- A determinação acompanha a situação da expedição.
Cada mudança fica no histórico e na Auditoria, com quem a fez.

## Listas de controle
O que a unidade continua acompanhando depois que a expedição termina. Cada unidade cria as suas, e cada lista mostra os registros ativos, os que têm revisão vencida e os que estão a vencer, com busca por nome ou processo.

Os modelos oferecidos na criação de uma lista dependem das competências da unidade (manual de Gestão do Sistema, Unidade). Remover a competência não arquiva a lista que já existe.

**Réus presos** se preenche sozinha com as prisões registradas na ficha dos processos (manual de Processos, aba Pessoas). Há uma linha por pessoa, com a situação dela em cada processo: preso ou solto. A revisão é contada somente na prisão preventiva por processo da unidade, a partir da última decisão. Prisão por processo que o perfil não pode abrir aparece apenas como **Preso por processo restrito**.

Nas **demais listas**, o registro é incluído pelo número do processo e por uma pessoa já vinculada a ele, com data-base e motivo. A mesma pessoa não tem dois registros ativos na mesma lista e no mesmo processo. O registro encerrado exige motivo e data, sai dos ativos, continua em **Encerrados** e não volta a ser alterado. Inclusão, alteração e encerramento ficam no histórico do registro e na Auditoria. Registro de processo restrito não aparece para quem não pode abrir o processo.

**Entrada pela expedição.** A tarefa cujo modelo está marcado com **Inclui em lista de controle ao concluir** pergunta, na conclusão ou na baixa da assinatura, quais pessoas do processo entram na lista, a data-base e as colunas próprias. Só vem marcada a pessoa quando o processo tem uma única. Quem já está ativo na lista não é incluído de novo, e a tarefa reaberta e concluída outra vez mantém o registro que gerou. **Concluir sem incluir** exige o motivo, que fica na Auditoria; é também o caminho quando o processo não tem pessoa vinculada ou o perfil não consulta pessoas. Por perguntar quem entra, essa tarefa não é concluída em lote. Cancelar a expedição depois não retira o registro: quem acompanha a lista o encerra, com o motivo.

**Revisão periódica.** A lista com prazo de revisão pode ter um **setor que recebe a revisão**. Quando o registro entra no prazo de aviso, ou já está vencido, o sistema abre sozinho a expedição **Revisão**, com uma tarefa para quem o setor indicar; se ninguém do setor puder abrir o processo, a tarefa fica sem responsável, para a chefia indicar. A verificação é feita de hora em hora e logo depois de incluir um registro ou salvar a lista. O prazo da tarefa é a data da revisão; se não houver expediente nesse dia, é o último dia útil anterior, porque a revisão não pode passar da data; um feriado cadastrado depois também antecipa o prazo. Se a data já passou, o prazo é o próprio dia da abertura. Na lista de réus presos, vale para a prisão preventiva registrada nos processos da unidade.

A tarefa de revisão só é concluída com a decisão e a data dela: **prorrogar**, e o prazo recomeça nessa data, ou **encerrar**, com o motivo. Na prisão, a decisão atualiza a ficha do processo e exige a permissão de alterar a situação prisional. Se a decisão já foi registrada na lista ou na ficha, a tarefa conclui sem perguntar. Reabrir a tarefa não desfaz a decisão. Fora da tarefa, o registro também é prorrogado pela própria lista, em **Prorrogar**; **Alterar** serve para corrigir uma data errada. Há uma só expedição por prazo: se ela for cancelada, o sistema não abre outra, e o registro continua em destaque. Sem setor, a lista só destaca o que vence. O sistema controla prazos e registra; não decide pela manutenção da medida.

**Relação em PDF.** A lista de registros próprios pode gerar uma relação para um destinatário, como o Cejusc. A configuração define o nome dele, o que o PDF mostra e, se for o caso, o dia do mês em que o sistema prepara a do mês anterior e avisa quem confere. Em **Relações em PDF**, na própria lista, a relação também é preparada para qualquer período de até um ano. Entram os registros cuja data-base de entrada está no período, inclusive os já encerrados; a prorrogação não muda essa data. Mês sem registros gera relação negativa.

Só chefia e magistrada preparam, abrem e conferem, porque a relação reúne processos de qualquer grau de sigilo; a tela avisa quando há processo ou pessoa de grau 2 a 5. É preciso abrir o PDF para aprovar, e a aprovação vale para aquele arquivo. Quem encontra erro devolve com o motivo ou corrige o registro. Se um registro ou a configuração mudar antes da aprovação, a versão perde a validade, e outra é preparada. Depois da aprovação, a correção gera uma relação retificadora, e a aprovada continua no histórico. A versão devolvida ou substituída perde o arquivo. Sem conferência, o aviso se repete a cada sete dias. Preparo, abertura, aprovação e devolução ficam na Auditoria, sem nomes.

**Cabeçalho.** Todo PDF gerado pelo Law começa com o tribunal; na linha seguinte, a vara e a comarca; depois, o endereço; e, por fim, o telefone e o e-mail. Os dados são os de **Sistema, Unidade**, e a tela das relações avisa o que estiver faltando. Se eles mudarem antes da aprovação, a versão precisa ser preparada de novo.

**Réu e vítima no PDF.** As colunas **Réu** e **Vítima** mostram nome, CPF, telefone principal e primeiro endereço do cadastro da pessoa. No processo cível, o autor aparece no lugar da vítima. Se a pessoa do registro é a vítima, só ela aparece nessa coluna, e não as outras vítimas do processo; o mesmo vale para o réu. O que falta no cadastro sai como não informado. Mudança nesses dados antes da aprovação invalida a versão; depois dela, só a troca de nome, de pessoa ou de outra coluna pede retificação.

**Envio por e-mail.** Com o endereço do destinatário preenchido na configuração da lista e o e-mail ligado no servidor, a aprovação envia o PDF conferido. A tela mostra o remetente e o destinatário antes de aprovar, e avisa quando o endereço não termina em `.jus.br`. O texto do e-mail não traz nome, número de processo nem o nome da lista. Cada relação sai uma única vez. Se a conexão falhar, o sistema tenta de novo até quatro vezes; aprovada uma retificadora nesse intervalo, a versão anterior não sai mais. Quando não é possível saber se a mensagem saiu, ele não repete: avisa quem confere, que pergunta ao destinatário e decide em **Enviar de novo**. Sem endereço, ou com o e-mail desligado, a aprovação não envia nada, e o PDF é encaminhado pelo meio usado hoje.

**Guarda.** O PDF aprovado é apagado três meses depois do envio ou, se não houve envio, da aprovação. Continuam guardados o período, a versão, a quantidade de registros, quem aprovou e quando foi enviada. As cópias de segurança do banco mantêm o arquivo até vencerem no próprio prazo.

## Relatórios
A Central analítica: tarefas por situação do prazo em cada grupo, evolução das vencidas e proporção no prazo, com **Exportar CSV auditado**. Mostra somente itens visíveis ao perfil.

## Configuração (catálogo)
Para quem gerencia o catálogo (`work.catalog.manage`): **Modelos** de expedição, **Listas**, **Numeração** e **Atos**. Os tipos, o fluxo e os limites entre eles são estrutura interna e não aparecem no menu; as telas continuam no endereço delas para quem gerencia o catálogo. O catálogo padrão é aplicado de forma explícita à unidade, não pela migração, e a ação consta na Auditoria.

**Modelos** monta a expedição como uma sequência de tarefas. A primeira nasce com a expedição; cada uma das seguintes é liberada quando a anterior termina, com o prazo contado da liberação, e as marcadas para o mesmo passo são feitas ao mesmo tempo. Cancelar uma tarefa também libera a próxima. Uma tarefa entra sempre, quando quem cria marca, ou conforme a resposta a uma pergunta do modelo, com opções escritas pela chefia. A resposta pode mudar na expedição até a sequência chegar à primeira tarefa que depende dela. A prioridade mínima e a subida por atraso são do modelo de expedição. O que está sendo montado fica em rascunho e só vale depois de publicado; **Como vai ficar** mostra as datas pela Agenda da unidade. No fim da tela ficam os modelos **Sugeridos pelas competências da unidade**: **Conferir** abre a sugestão, com o que a lei pede, para ajustar tarefas e prazos. Ela só vale depois de publicada e, ao virar rascunho ou modelo, sai da lista de sugestões. O modelo que a unidade já tem com o mesmo nome não é sugerido. Expedições abertas antes da sequência continuam com todas as tarefas liberadas.

Na aba **Tarefas**, cada modelo de tarefa diz o nome, o prazo, os pontos e **quem faz**: uma pessoa ou um setor. A **contagem do prazo** pode ser em dias corridos, em dias úteis ou **conforme a competência do processo**, que é a opção inicial de um modelo novo: a vara criminal conta dias corridos e a cível, dias úteis. A contagem fica definida quando a tarefa ou a expedição é criada, e mudar a competência do processo depois não altera o que já foi aberto. No setor, a tarefa vai para quem teve menos pontos nos últimos 30 dias, com as tarefas concluídas ou não, para que terminar rápido não traga mais trabalho. Quem está afastado não recebe, e os dias de afastamento não contam: a comparação é de pontos por dia presente. A ordem da fila só desempata. Quem é indicado pelo sistema aparece como **Responsável a confirmar** até a chefia confirmar ou a pessoa começar: quem inicia ou conclui uma tarefa fica confirmado nela e nas outras da mesma expedição. Sem ninguém presente no setor, a tarefa vai para quem concluiu a primeira tarefa da expedição, já confirmada; se ainda não houve conclusão, fica sem responsável até alguém ser indicado. A tarefa de assinatura não segue essa regra: sem responsável, ela espera a indicação de quem assina. Modelos que ainda usam as regras antigas continuam funcionando, e a tela pede o setor ou a pessoa na próxima versão. A prioridade mínima e a subida por atraso do modelo de tarefa valem só para a tarefa avulsa.

A tarefa marcada **É prazo da defesa** conta **em dobro** quando há **Defensor público** entre as pessoas do processo, no cível e no crime (CPC, art. 186; LC 80/1994, arts. 44, I, 89, I, e 128, I). A marca é do modelo, porque a dobra vale para o prazo de a defesa se manifestar, e não para o trabalho do cartório, como expedir um mandado. O prazo gravado continua o simples, e o início da contagem não muda. Vincular, trocar de papel ou retirar o Defensor público reconta as tarefas abertas marcadas, com aviso ao responsável; o advogado, inclusive o dativo, não tem o dobro. Se o processo tem réus com defensores diferentes, confira a quem a tarefa se refere: a data pode ser marcada à mão, e deixa de ser recalculada. O dobro da Fazenda e o do Ministério Público, no cível, ainda não são contados sozinhos.

Só a tarefa marcada **É assinatura** oferece a etapa de assinatura; nas demais, a opção não aparece ao movimentar. Ela é assinada pelo responsável dela, seja qual for o perfil: ela já nasce em **Assinaturas** para essa pessoa e acompanha a troca de responsável. **Dar baixa** libera a próxima tarefa. **Devolver** reabre a tarefa anterior, com a mesma pessoa, o mesmo número de documento e o prazo contado de novo; quando ela termina, a assinatura volta a ser pedida.

**Listas** cria e altera as listas de controle, a partir de um modelo pronto (réus presos, monitoramento eletrônico e medidas protetivas) ou em branco: nome, prazo de revisão e de aviso em dias, até 8 colunas próprias (data, texto, opção ou sim e não) e motivos de encerramento. O tipo de uma coluna já criada não muda. Só há uma lista de réus presos ativa por unidade. O prazo de revisão alterado vale para os próximos registros; na de réus presos, vale na hora. O setor que recebe a revisão é opcional. A lista que um modelo em uso ou uma tarefa ainda aberta alimenta, ou que tem revisão em andamento, não pode ser arquivada. Arquivar tira a lista da operação e mantém registros e histórico; ela pode ser reativada.

**Numeração** mostra a contagem de cada setor por tipo de documento (começa com Ofício; a chefia cria outros). A tarefa marcada com **Gera número ao concluir** gera o número na conclusão, pelo setor de quem conclui. O servidor não escolhe: quem não está em nenhum setor não conclui essa tarefa. A chefia, a magistrada e a administração escolhem o setor, já sugerido pelo setor da tarefa. A contagem volta a 1 em 1º de janeiro. Antes do primeiro número do ano, a chefia pode informar o último já usado. Um número nunca é reaproveitado: a tarefa reaberta mantém o seu, e o da expedição cancelada aparece como Cancelado. O número gerado aparece na coluna Documento da expedição. Na lista, o processo que o perfil não pode ver aparece como restrito.

**Atos** é a lista única do que acontece no processo e dá início ao trabalho. Cada ato tem o setor para onde leva o processo (ou "Não move"), o modelo de expedição que sugere e os movimentos do CNJ que valem por ele. Um movimento do CNJ pertence a um ato só e decide antes do título do andamento. A nova expedição pede o ato de origem e já traz o modelo sugerido, que pode ser trocado. Renomear ou excluir um ato não altera as expedições que já existem.

**Movimentação de origem.** Quando o processo já foi consultado no DataJud, o campo **Ato de origem** da nova expedição traz primeiro as movimentações dele que correspondem aos atos cadastrados, da mais nova para a mais antiga (até 50), com data, título e ato; abaixo ficam todos os atos. Escolher uma movimentação preenche o ato, sugere o modelo e liga a expedição a ela. Se ela já gerou outra expedição não cancelada, a tela avisa, mas não impede. O vínculo usa o código do CNJ com a data e hora, porque o DataJud não informa um identificador próprio; o id que aparece no sistema do tribunal pode ser digitado no campo opcional. A escolha direta do ato continua valendo, inclusive para processo novo, em sigilo ou ainda não atualizado na base pública. Trocar a origem depois retira o vínculo, e a troca fica na auditoria.

## Permissões
| Ação | Permissão |
|---|---|
| Ver painel, tarefas, expedições e relatórios | `work.read` |
| Criar tarefa ou expedição | `work.create` |
| Indicar ou trocar responsável | `work.assign` |
| Consultar as listas de controle | `work.read`, `process.read` e `person.read` |
| Incluir, alterar, prorrogar e encerrar registro de lista | `work.update`, `process.read` e `person.read` |
| Preparar, abrir, conferir e enviar relações em PDF | `work.control_report.approve`, `process.read`, `person.read` e perfil Magistrada ou Chefia; com réu ou vítima no PDF, abrir, aprovar e enviar pedem também `person.document.reveal` |
| Criar, alterar e arquivar listas | `work.catalog.manage`, `process.read` e `person.read` |
| Gerir modelos, numeração e atos | `work.catalog.manage` |

## Regras do menu
O módulo aparece esmaecido, com aviso, se o plano da unidade não incluir Expedições. Sem o módulo Processos, as telas de Expedições não são oferecidas.
