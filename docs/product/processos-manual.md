# Manual do módulo Gestão de Processos (Fokus Law)

Este manual descreve, em linguagem de cartório, o que cada tela do módulo Gestão de Processos mostra e quem pode fazer o quê. Um link só aparece no menu para quem pode abrir a tela correspondente. Quem não pode ver processos não recebe a lista, nem a contagem de processos restritos.

## Painel
Quatro indicadores: **Processos cadastrados**, **Com novidade** (processos com movimentação nova vinda da consulta externa), **Sem situação** (ainda sem situação definida) e **Restritos** (com sigilo acima do público). Quem lê processos (`process.read`) vê o Painel.

O quadro **Prescrição** conta os processos pela imputação em pior situação: **prazo vencido, conferir**, **risco alto**, **risco médio** e **risco baixo**, além dos que têm dado faltando ou prazo suspenso. Só entram os processos com imputação cadastrada. Cada linha abre a mesma lista no Acervo, do prazo mais próximo ao mais distante.

O quadro **Processos parados** conta os processos sem despacho, decisão ou sentença, em dias corridos: **mais de 60**, **perto de 100**, **mais de 100** e **mais de 120** (prazo do Provimento CNJ 193/2025). "Mais de 60" inclui as faixas seguintes. Cada linha abre a mesma lista no Acervo, começando pelo que espera há mais tempo. Processos suspensos, arquivados ou em recurso aparecem como **pausados**, com a contagem de cada motivo, e ficam fora da contagem; os que não têm nenhum andamento aparecem como **sem informação**, nunca como em dia. A chefia ou a magistrada muda os prazos em **Sistema > Unidade**.

**Relatório em PDF.** O botão do quadro abre a relação dos processos acima do primeiro prazo, do que espera há mais tempo, com classe, setor, último ato do juiz, dias, faixa e último andamento, mais as contagens e o que ficou fora delas. Não traz nome de parte, só inclui os processos que o perfil de quem gera pode ver (até 2.000) e a geração fica na auditoria.

**Avisos.** Quem define os prazos (chefia e magistrada) recebe um aviso quando um processo passa do limite (padrão: 100 dias) e outro quando passa do prazo de referência (120), além de um resumo por semana com as contagens. O aviso não traz nome nem número; o do processo só chega a quem o lê. Os avisos aparecem no sino e seguem para o e-mail e os outros canais conforme **Sistema > Notificações**, em **Processos parados**: por padrão, o e-mail vai no resumo do dia.

**Prisões a conferir.** O quadro só aparece quando o DataJud informa uma prisão e nenhum réu consta como preso no processo (**prisão sem registro**), ou informa uma soltura e ainda há réu preso na ficha (**soltura sem registro**). Cada contagem abre a lista no Acervo, do andamento mais antigo ao mais recente. A chefia e a magistrada recebem um aviso, sem nome nem número, quando surge um caso novo. Processo sigiloso não é consultado no DataJud: nele, a prisão depende só do registro da unidade.

## Acervo
Lista os processos da unidade que o perfil pode ver. Processos com sigilo que o perfil não alcança não aparecem na lista, na busca nem nos totais.

- **Busca por número CNJ ou nome da parte** (réu, vítima e demais pessoas vinculadas) e **filtros** (classe, situação, tempo sem ato do juiz, prescrição, prisão sem registro, setor, origem do setor e prioridade). A origem do setor separa movimento manual, por modelo, pelo DataJud ou processos ainda sem movimento. Os filtros são aplicados no servidor, sobre todos os processos, e não só sobre a página aberta; o botão de limpar volta à lista inteira.
- **Exibir** escolhe as colunas exibidas: Setor, Origem do setor, Assuntos, Situação, Prescrição, Último ato do juiz, Última consulta e Sigilo. Por padrão a origem do setor e a última consulta ficam desligadas; a escolha vale só enquanto a tela está aberta e volta ao padrão ao recarregar.
- **Último ato do juiz:** acima do primeiro prazo, uma etiqueta diz há quantos dias o processo está parado, e a cor acompanha a gravidade. Nos dez dias antes do próximo limite, ela diz também quanto falta ("faltam 8 para 120"). Dentro do prazo, mostra só os dias.
- **Prescrição:** etiqueta dupla com o último dia do prazo e o risco. "Venceu em" com "conferir" quer dizer que a conta terminou, e não que o crime prescreveu: quem declara é a magistrada.
- **No celular**, cada processo é um cartão com o menu no alto, à direita. A situação só aparece quando foge do comum (suspenso, em recurso); "Em andamento" fica na ficha.
- **Menu da linha:** "Mover para <setor>", um item por setor da unidade, muda o processo de setor, e o card abre ao clicar na linha.
- **Cadastrar processo** leva à tela Novo processo e só aparece para quem pode criar (`process.create`).

Abrir um processo mostra o **card** em painel lateral, com o endereço do processo na barra (`?cnj=`), de modo que o link pode ser copiado e reaberto. O endereço antigo de página própria do processo abre o mesmo card. Escape fecha o card e devolve o foco à linha de origem.

## Card do processo
No alto do card ficam o número, a classe e os assuntos, com dois botões à direita: abrir a página do processo e fechar. A situação só aparece ali quando foge do comum.

As abas são **Dados**, **Andamentos**, **Pessoas**, **Imputações**, **Tarefas**, **Expedições** e **Histórico**. Os contadores aparecem antes do clique; o de Pessoas fica em destaque quando não há ninguém cadastrado.

- **Andamentos** traz o que o DataJud e o DJEN informam, com data e hora na mesma linha. Só a publicação do DJEN leva a origem.
- **Tarefas** reúne as tarefas e os prazos do processo, que antes eram duas abas: as abertas primeiro, da mais urgente à mais distante, e as concluídas depois. Cada linha diz o que a data significa ("vence em", "venceu em" ou "prazo era"). O vencimento segue a Agenda da unidade e não substitui o prazo processual.
- **Histórico** mostra quem mudou o quê. Nas telas de trabalho, o servidor aparece pelo nome e último sobrenome; o nome inteiro fica na gestão de usuários, na auditoria e nos documentos.

### Dados
- **Cadastro:** segmento, tribunal e comarca de origem, lidos do próprio número do processo (o nome da comarca aparece para a Bahia; nos demais tribunais, só o código); classe, assuntos, nível de sigilo, prioridades legais, setor ativo e situação. A edição é por campo, em classe, assuntos, sigilo, prioridades e situação, para quem pode corrigir o processo. Sem a resposta do DataJud, classe e assuntos são informados pelo número da tabela do CNJ e passam a ser exibidos como texto.
- **Último ato do juiz:** o ato e a data de onde a contagem parte. O ato vem dos andamentos do DataJud, reconhecido pelo código da tabela do CNJ (Decisão, Despacho e Julgamento). Conclusão, juntada e certidão não contam. O Law guarda os 200 andamentos mais recentes de cada processo e, além deles, o último ato do juiz e o último andamento de suspensão, arquivamento ou recurso, para que a contagem não parta de uma data errada em processo com muito andamento de cartório. A linha mostra também o **último andamento** de qualquer tipo, para distinguir o processo que anda no cartório do que está parado por inteiro, e, quando há alerta, o atalho **Abrir expedição para este processo**, que leva ao cadastro de expedição já com o número. Quem corrige o processo pode **registrar o ato à mão** (despacho, decisão ou sentença, com a data): é o caminho do processo sigiloso, que não vai à consulta externa, e do ato que o DataJud ainda não publicou. Vale o mais recente dos dois.
- **Situação prisional:** a linha só aparece quando há prisão ou soltura sem registro. Ela diz o que o DataJud informa e em que data; o andamento não traz o nome do réu, e por isso o sistema não registra nada sozinho. Há dois caminhos: **Registrar na aba Pessoas**, onde a prisão é lançada no réu certo, ou **Não há prisão a registrar**, para o mandado ainda não cumprido ou a prisão já terminada. A conferência fica no histórico, e o aviso volta se o DataJud informar outro andamento do mesmo tipo. Contam a prisão preventiva decretada ou mantida, a temporária dos últimos 60 dias, o flagrante convertido e a liberdade provisória negada; e, como soltura, a prisão revogada, a liberdade provisória concedida e o flagrante relaxado. A prisão civil não entra. Com mais de um réu, contados os que saíram em desmembramento, a soltura de um não apaga o aviso da prisão, porque pode haver outro preso. Quando o inquérito já seguiu para a ação penal, o aviso aparece na ação penal, e diz que o andamento é de processo ligado; se a ação penal é sigilosa, ele continua no inquérito. O registro encerrado como feito por engano não conta. **Limite:** havendo um réu preso na ficha, o sistema não tem como saber que outro andamento de prisão é de réu diferente, e não avisa; confira os demais réus na aba Pessoas.
- **Inclusões de sigilo:** em processo restrito, quem gerencia concede e revoga o acesso de pessoas específicas. Sem a permissão, o bloco não é nem solicitado ao servidor.

### Andamentos
- **Consultas externas:** mostram a fonte (por exemplo, DataJud), a data da consulta, o selo **Novidade** quando há movimentação nova, e a **política de reconsulta** (próxima janela, fila aguardando o worker, ou desligada por sigilo ≥ 1 / situação arquivada), alinhada a Sistema › Integrações. A hora dos andamentos do DataJud é a do tribunal, lida no fuso da unidade; o andamento que a fonte envia sem hora mostra só o dia.

### Nome das partes
O papel no processo diz a posição da pessoa, e a **classe** diz como ela é chamada. Quem está na posição de réu aparece como **Investigado** no inquérito policial, **Flagranteado** no auto de prisão em flagrante, **Autor do fato** no termo circunstanciado, **Investigado** também nos demais procedimentos investigatórios, **Representado** no pedido de prisão, **Requerente** na liberdade provisória e no relaxamento, **Paciente** no habeas corpus e **Apenado** na execução. Na medida protetiva, as partes são **Requerido** e **Requerente**; no processo por calúnia, injúria ou difamação, **Querelado** e **Querelante**.

No **processo cível**, quem pede é o **Autor** e quem responde é o **Réu**; no cumprimento de sentença e na execução, **Exequente** e **Executado**; nos embargos, **Embargante** e **Embargado**; na interdição, **Requerente** e **Interditando**; no inventário e no arrolamento, **Inventariante** e **Inventariado**, com os herdeiros como terceiros interessados; no mandado de segurança, **Impetrante** e **Impetrado**. O defensor particular aparece como **Advogado**, e as testemunhas, como do autor ou do réu. O processo é cível pela classe; sem ela, pela competência.

Na **Infância e Juventude**, quem responde pelo ato infracional é o **Adolescente**: ali o cadastro aceita pessoa menor de 18 anos nessa posição e não mostra situação prisional. A internação provisória é acompanhada pela lista de controle própria. Nas classes cíveis e administrativas da infância, as partes são **Requerente** e **Requerido**.

No inquérito, a pessoa passa a **Indiciado** quando a unidade registra o indiciamento: no menu da linha, em Pessoas, **Registrar indiciamento**, com a data do ato do delegado. O registro pode ser corrigido ou retirado e fica na Auditoria.

Quando a classe muda, por exemplo de inquérito para ação penal, o nome muda sozinho, sem refazer o vínculo. Processo sem o número da classe usa Réu e Vítima. Os totais do painel de Contatos, que misturam processos, também.

### Processos ligados
O flagrante, o inquérito e a ação penal têm números diferentes. Na aba **Dados**, o quadro **Processos ligados** mostra a linha entre eles, o que foi desmembrado e o que serve de apoio, e cada número abre o processo. Quem não pode abrir um deles vê apenas que existe um processo ligado, sem número nem nomes.

**Trazer dados** busca o que já está cadastrado em outro processo da unidade. O sistema sugere os de fase anterior com réu ou vítima em comum; também dá para procurar por número ou nome da parte. No cadastro de um processo novo, o campo **Processo de origem** leva direto à conferência. Tudo vem marcado, e a unidade desmarca o que não serve:

- **Copiados:** pessoas, com o nome do papel conforme a classe nova; crimes, com a data do fato e sem os marcos do processo (denúncia, pronúncia, sentença); assuntos, se o processo ainda não tiver; e prioridades.
- **Passam para o processo novo:** a prisão ativa, com as decisões e a mesma contagem da revisão, e os registros ativos das listas de controle. Eles mudam de processo, e não são copiados, para a mesma prisão não aparecer nem ser contada duas vezes. A tarefa de revisão já aberta continua valendo onde está.
- **Ficam na origem:** tarefas, expedições, documentos e andamentos.

A prescrição do crime trazido passa a ser acompanhada só no processo novo. Na origem, a imputação fica encerrada como **Segue acompanhada em outro processo**, e a capitulação antiga permanece como histórico. A opção de **arquivar a origem** vem marcada para flagrante e inquérito e tira a origem dos alertas de processo parado. A **medida protetiva** é de apoio: empresta pessoas e prioridades e continua ativa, com as listas dela. De um processo de fase posterior nada é trazido: a prisão iria para o processo errado. Quando os dois são da mesma fase, ou falta a classe de um deles, a unidade diz se o outro é de apoio ou a fase anterior, e o arquivamento começa desmarcado. Crime que o processo novo já tem (mesmo réu, mesmo dispositivo e mesma data do fato) não é copiado; só o registro da origem se encerra. Sem a data do fato, ele vem, e a unidade apaga se for repetido. Se a origem for mais sigilosa, a conferência propõe subir o sigilo do processo que recebe.

**Desmembrar** (CPP, art. 80) separa os réus em dois processos, que seguem ativos. A unidade informa o número novo e o motivo e escolhe, réu por réu, quem fica e quem vai. Prisões, crimes, suspensões e listas acompanham cada réu; vítimas e testemunhas vão para os dois; advogados e defensores, só os que a unidade marcar, porque o Defensor público dobra prazo. O réu citado por edital que não compareceu (CPP, art. 366) pode ser marcado como suspenso, com a data: a prescrição para só para ele, e ele entra na lista escolhida. O processo que ficar só com suspensos passa à situação **Suspenso**. O novo processo nasce com o mesmo sigilo, mas as inclusões de acesso de um processo sigiloso não são copiadas. Para levar outro réu ao mesmo desmembrado depois, usa-se de novo **Desmembrar** com o mesmo número; se o desmembrado estava **Suspenso** e recebe réu que responde ao processo, a situação é retirada.

Se a tarefa de revisão aberta trata de algo que passou para um processo que o servidor não pode abrir, ela avisa isso, sem número nem nome, e a chefia registra a decisão.

**Desfazer ligação** retira só a ligação: o que já foi trazido continua onde está.

### Competência
Com uma só competência em uso, todo processo a recebe e nada aparece na ficha. Com mais de uma, a linha **Competência** mostra a do processo. O sistema a sugere pela classe do CNJ; quando a classe não diz, aparece **A definir**, e a unidade escolhe. Mudar a classe depois não troca a competência já definida. Quem edita o cadastro pode corrigi-la, e a mudança fica no histórico.

A competência decide se o processo recebe imputação nova e quais prioridades legais podem ser marcadas. Trocá-la não altera expedições, pessoas, imputações nem prioridades que o processo já tem.

### Imputações
Faz parte das competências **Vara Criminal**, **Tribunal do Júri** e **Juizado Especial Criminal** (manual de Gestão do Sistema, Unidade). Sem ela, só o processo que já tem imputação mostra a prescrição, e a aba some quando a unidade não tem nenhuma.

Aparece para quem lê Pessoas (`person.read`). Cada réu tem uma lista própria, e cada crime é um registro, porque a prescrição corre em separado para cada um (Código Penal, art. 119).

- **Crime:** a busca aceita nome, artigo ou número da lei ("roubo", "157", "11.343"), ou a lei inteira, dispositivo a dispositivo. A pena é a da data do fato; a lei posterior só entra quando a pena máxima é menor. O que não está no catálogo é digitado, com a pena máxima, e volta como sugestão nas próximas buscas.
- **Conta:** data do fato, recebimento da denúncia, pronúncia, sentença condenatória publicada, acórdão que condenou ou confirmou a condenação, tentativa, causas de aumento e de diminuição, idade do réu e suspensões. "Como o prazo foi calculado" mostra cada passo. Faltando dado, a tela diz qual, e não estima. No crime permanente vale a lei da data em que ele cessou, e regra mais grave não alcança fato anterior a ela: nesse caso a tela avisa. Se o réu fizer 70 anos antes do fim do prazo, a data mostrada é a útil para a condenação, com a explicação.
- **Risco:** segue os prazos de **Sistema > Unidade** (padrão: 180 dias para alto e 365 para médio). Sentença prevista para depois do prazo é risco alto; citação ou defesa pendente e processo sem ato do juiz além do limite sobem um degrau, cada um, quando o prazo já está à vista.
- **Conferência:** quem tem a permissão **Conferir a conta de prescrição** marca "Conferi a conta". Por padrão é a magistrada; o administrador pode dar a permissão ao perfil do gabinete, em Sistema > Usuários e Perfis. Se um dado que muda o resultado for alterado depois, a tela pede outra. Se duas pessoas alteram a mesma imputação ao mesmo tempo, a segunda é avisada e nada se perde.
- **Sentença e multa:** pena aplicada, regime, dias-multa e fração ficam gravados. Na condenação, **Dados para a Guia** reúne o que o servidor lança no sistema do tribunal (fato, crime, hediondez, sentença, pena, regime, multa e trânsito), diz o que falta e copia tudo de uma vez. O Law não emite a Guia nem outro documento. O valor da multa usa o salário mínimo da data do fato, sem a correção monetária do art. 49, § 2º, que depende da data da execução.
- **Avisos:** quem define os prazos dos alertas (chefia e magistrada) e quem confere a conta recebem aviso, uma vez por etapa e por data, de cada imputação, quando o risco fica alto, no último aviso (padrão: 90 dias) e quando o prazo vence pela conta. O aviso não traz nome nem crime.

**Mudança na lei.** Uma vez por dia o sistema lê no Planalto o Código Penal, a Lei de Drogas e as demais leis do catálogo. Se um artigo muda, a chefia e a magistrada recebem aviso, e em **Sistema > Unidade** aparecem o texto anterior, o novo e a pena proposta já preenchida. Depois de **uma confirmação**, com a data em que a lei entrou em vigor, a conta de todos os processos da unidade passa a usar a pena nova nos fatos posteriores, ou nos anteriores, se ela for menor. As contas conferidas que mudarem pedem nova conferência. Sem confirmação, nada muda. Se a mudança for em uma regra do cálculo, como os prazos do art. 109, a tela avisa que o próprio sistema precisa ser atualizado.

Em **Última leitura de cada lei**, cada lei mostra quando foi lida e, se a última tentativa falhou, a hora e o motivo (por exemplo, o Planalto não respondeu a tempo ou recusou o acesso). A chefia e a magistrada podem pedir a leitura na hora, em **Verificar agora**: as leis são lidas uma a uma, a tela acompanha e diz o resultado. Um novo pedido só é aceito cinco minutos depois da última leitura, para não insistir na fonte.

O que o sistema não calcula: a prescrição da execução, o acréscimo da continuidade delitiva e do concurso de crimes, e as causas que dependem de decisão. Réu com imputação em aberto não pode ser desvinculado: encerre-a antes, com o motivo.

### Pessoas
Lista as pessoas do cadastro ligadas ao processo, cada uma com **um papel por processo**: Réu, Vítima, Testemunha da defesa, Testemunha da acusação, Defensor público, Defensor, Promotor de justiça, Assistente de acusação e Terceiro interessado. O processo cível oferece **Autor** e não oferece Vítima nem Assistente de acusação; o vínculo feito antes com outro papel continua como está. O papel pertence ao vínculo com o processo, não à pessoa: a mesma pessoa pode ter papéis diferentes em processos diferentes.

- **Vincular pessoa:** busca no cadastro por nome ou razão social. Cada resultado mostra a natureza, o documento principal **mascarado** (por exemplo, `CPF ***.***.*47-25`), a cidade e, na pessoa física, a data de nascimento, para distinguir homônimos. O número completo do documento nunca chega ao navegador. Depois de escolher a pessoa, define-se o papel e vincula-se.
- **CPF obrigatório para vincular**, com uma exceção: quem não tem CPF nem CNPJ no cadastro pode ser vinculado com a opção **Sem documento** marcada, sem justificativa. A linha da pessoa mostra então "Sem documento".
- **Réu**, no processo criminal, só aparece como papel quando a unidade tem o adicional Réus (módulo de Pessoas para varas criminais). Sem o adicional, o papel fica oculto. O processo cível sempre o oferece, aceita réu menor de idade e não registra prisão nova. Réus de antes do adicional ficam numa lista própria, **Réus do cadastro anterior**, sem unificação automática com o cadastro de pessoas.
- **Alterar papel** e **desvincular** ficam no menu de cada linha. Ambos vão para a Auditoria, sem dados pessoais.
- **Situação** aparece na linha do réu e abre a **Situação prisional**. São dois níveis: o status **Réu preso** é da pessoa e existe enquanto houver ao menos uma prisão ativa; em cada processo ela está **presa** ou **solta**. Ali se registra a prisão por este processo (como começou, data e unidade prisional), a prisão por outra Vara e o fim de cada uma, com data e motivo. A de outra Vara guarda a data da última conferência, porque o Law não recebe notícia da soltura. A prisão por outro processo da unidade só se altera por ele; se o perfil não pode abrir esse processo, a tela diz apenas que há prisão ativa.
- **Prazos no recesso**, na aba Dados do processo criminal: diz se os prazos ficam suspensos ou correm no recesso registrado na Agenda, e por quê. Réu preso e Lei Maria da Penha aparecem sozinhos; a decisão do juiz que declara a urgência (CPP, art. 798-A, III) é marcada ali.
- **Histórico da prisão:** mostra, em ordem, o início, a conversão em preventiva, a prorrogação, a manutenção, a transferência de unidade e as demais decisões, com a data da próxima revisão no fim. **Registrar decisão** pode ligar a linha a um ato do processo no DataJud, que preenche a data. O tipo atual da prisão, o local e a revisão saem do histórico. Decretação, conversão e manutenção na revisão sempre reiniciam o prazo de 90 dias (CPP, art. 316, parágrafo único); no pedido de liberdade negado, na pronúncia, na sentença e em outra decisão, quem registra confere a marca. A tarefa de revisão concluída com a prisão mantida registra a linha sozinha. A decisão lançada por engano pode ser excluída, com registro na Auditoria, exceto o início e a que veio da tarefa de revisão. A prisão registrada antes desta mudança aparece com o início e a última decisão; ao lançar a conversão, a tela pergunta se antes era flagrante ou temporária.
- **Prioridades automáticas:** réu preso por este processo marca **Réu preso**; réu solto nele e preso por outro marca **Preso em outro processo**. O sistema põe, bloqueia e retira as duas. A marca de réu preso feita à mão antes desta regra permanece, com o aviso de identificar quem está preso, e passa a ser do sistema quando a prisão é registrada.
- Enquanto o réu estiver preso por este processo, não é possível mudar o papel dele nem removê-lo.
- Quem não pode cadastrar pessoas vê a mensagem "Ninguém com esse nome" sem o atalho para cadastrar.

### Tarefas
Mostra as tarefas ligadas **àquele número de processo**, e só elas, respeitando o sigilo.

### Expedições
Aba do módulo de Expedições (`work.read`): lista as expedições daquele CNJ em todos os espaços, com a mesma regra de visibilidade e sigilo. Quem não lê Expedições não vê a aba. Abaixo delas aparecem os registros do processo nas **listas de controle**, ativos e encerrados, para quem também consulta pessoas.

## Novo processo
Formulário com **Número CNJ**, **Sigilo** e **Prioridades legais**. A classe e os assuntos vêm do DataJud quando a consulta responde; quando não, são informados pelo número da tabela do CNJ. Prioridades legais travadas pelo cadastro, como a de criança e adolescente quando a vítima é menor, não podem ser desmarcadas. Só aparece para quem tem `process.create`.

## Rótulos de sigilo
Os graus 0 a 5 usam um glossário só (Decreto Judiciário nº 218/2025): **Público**, **Segredo de justiça**, **Sigilo mínimo**, **Sigilo médio**, **Sigilo intenso** e **Sigilo absoluto**. O seletor do cadastro e o selo de sigilo nas tarefas e expedições mostram os mesmos nomes.

## Setores
Configuração em **Sistema > Setores** (permissão `process.catalog.manage`, separada da de catálogo de Expedições). Define os setores onde o processo fica (por exemplo, Gabinete e Cartório) e o **setor inicial** (onde está o processo que nunca foi movido). Os **atos que movem o processo**, cada um para o setor escolhido, venha o processo de onde vier, ficam em **Expedições > Atos** (`work.catalog.manage`). A regra vale para qualquer setor ativo e segue o setor mesmo que ele mude de nome; se o setor de destino for arquivado, o ato fica pendente até a escolha de outro. A unidade começa com Despacho, Sentença, Decisão, Decisão interlocutória e Termo de audiência para o Cartório, e Conclusão para o Gabinete. "Conclusos" não é ato, é a situação de quem já está no gabinete: um andamento como "Conclusos para despacho" não move o processo. Cada servidor pertence a um setor. O setor do processo também pode ser mudado à mão no Acervo, e a origem da mudança aparece como "movido manualmente", "modelo" ou "DataJud".

## Permissões
| Ação | Permissão |
|---|---|
| Ver Painel, Acervo e card | `process.read` |
| Cadastrar processo | `process.create` |
| Vincular pessoa ao processo | `process.create` e `person.read` |
| Gerenciar Setores e atos | `process.catalog.manage` |
| Registrar o último ato do juiz | `process.create` |
| Mudar os prazos dos alertas | `process.alerts.manage` (só Chefia e Magistrada) |
| Conferir a conta de prescrição | `process.prescription.review` (Magistrada, por padrão; qualquer perfil pode recebê-la) |
| Ver a seção Pessoas do card | `person.read` |

Os perfis padrão e o que cada um recebe estão em Sistema > Perfis.

## Regras do menu
O módulo aparece esmaecido, com aviso, se o plano da unidade não incluir Processos. As telas de Expedições exigem Processos habilitado: não existe Expedições sem Processos.
