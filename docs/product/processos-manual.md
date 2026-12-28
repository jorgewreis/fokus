# Manual do módulo Gestão de Processos (Fokus Law)

Este manual descreve, em linguagem de cartório, o que cada tela do módulo Gestão de Processos mostra e quem pode fazer o quê. Um link só aparece no menu para quem pode abrir a tela correspondente. Quem não pode ver processos não recebe a lista, nem a contagem de processos restritos.

## Painel
Quatro indicadores: **Processos cadastrados**, **Com novidade** (processos com movimentação nova vinda da consulta externa), **Sem situação** (ainda sem situação definida) e **Restritos** (com sigilo acima do público). Quem lê processos (`process.read`) vê o Painel.

O quadro **Processos parados** conta os processos sem despacho, decisão ou sentença, em dias corridos: **mais de 60**, **perto de 100**, **mais de 100** e **mais de 120** (prazo do Provimento CNJ 193/2025). "Mais de 60" inclui as faixas seguintes. Cada linha abre a mesma lista no Acervo, começando pelo que espera há mais tempo. Processos suspensos, arquivados ou em recurso aparecem como **pausados** e ficam fora da contagem; os que não têm nenhum andamento aparecem como **sem informação**, nunca como em dia. A chefia ou a magistrada muda os prazos em **Sistema > Unidade**.

## Acervo
Lista os processos da unidade que o perfil pode ver. Processos com sigilo que o perfil não alcança não aparecem na lista, na busca nem nos totais.

- **Busca por número CNJ ou nome da parte** (réu, vítima e demais pessoas vinculadas) e **filtros** (classe, situação, tempo sem ato do juiz, setor, origem do setor e prioridade). A origem do setor separa movimento manual, por modelo, pelo DataJud ou processos ainda sem movimento. Os filtros são aplicados no servidor, sobre todos os processos, e não só sobre a página aberta; o botão de limpar volta à lista inteira.
- **Display** escolhe as colunas exibidas: Setor, Origem do setor, Assuntos, Situação, Último ato do juiz, Última consulta e Sigilo. Por padrão a origem do setor fica desligada; a escolha vale só enquanto a tela está aberta e volta ao padrão ao recarregar.
- **Último ato do juiz:** acima do primeiro prazo, uma etiqueta dupla diz há quantos dias o processo está parado e qual prazo passou ou está perto. Dentro do prazo, mostra só os dias.
- **Menu da linha:** "Mover para <setor>", um item por setor da unidade, muda o processo de setor, e o card abre ao clicar na linha.
- **Cadastrar processo** leva à tela Novo processo e só aparece para quem pode criar (`process.create`).

Abrir um processo mostra o **card** em painel lateral, com o endereço do processo na barra (`?cnj=`), de modo que o link pode ser copiado e reaberto. O endereço antigo de página própria do processo abre o mesmo card. Escape fecha o card e devolve o foco à linha de origem.

## Card do processo
O card tem três abas, que carregam ao abrir (os contadores aparecem antes do clique): **Dados**, **Pessoas** e **Tarefas**.

### Dados
- **Cadastro:** segmento, tribunal e comarca de origem, lidos do próprio número do processo (o nome da comarca aparece para a Bahia; nos demais tribunais, só o código); classe, assuntos, nível de sigilo, prioridades legais, setor ativo e situação. A edição é por campo, em classe, assuntos, sigilo, prioridades e situação, para quem pode corrigir o processo. Sem a resposta do DataJud, classe e assuntos são informados pelo número da tabela do CNJ e passam a ser exibidos como texto.
- **Último ato do juiz:** o ato e a data de onde a contagem parte. O ato vem dos andamentos do DataJud, reconhecido pelo código da tabela do CNJ (Decisão, Despacho e Julgamento). Conclusão, juntada e certidão não contam. Quem corrige o processo pode **registrar o ato à mão** (despacho, decisão ou sentença, com a data): é o caminho do processo sigiloso, que não vai à consulta externa, e do ato que o DataJud ainda não publicou. Vale o mais recente dos dois.
- **Inclusões de sigilo:** em processo restrito, quem gerencia concede e revoga o acesso de pessoas específicas. Sem a permissão, o bloco não é nem solicitado ao servidor.
- **Consultas externas:** mostram a fonte (por exemplo, DataJud), a data da consulta, o selo **Novidade** quando há movimentação nova, e a **política de reconsulta** (próxima janela, fila aguardando o worker, ou desligada por sigilo ≥ 1 / situação arquivada), alinhada a Sistema › Integrações. A hora dos andamentos do DataJud é a do tribunal, lida no fuso da unidade; o andamento que a fonte envia sem hora mostra só o dia.

### Pessoas
Lista as pessoas do cadastro ligadas ao processo, cada uma com **um papel por processo**: Réu, Vítima, Testemunha da defesa, Testemunha da acusação, Defensor público, Defensor, Promotor de justiça, Assistente de acusação e Terceiro interessado. O papel pertence ao vínculo com o processo, não à pessoa: a mesma pessoa pode ter papéis diferentes em processos diferentes.

- **Vincular pessoa:** busca no cadastro por nome ou razão social. Cada resultado mostra a natureza, o documento principal **mascarado** (por exemplo, `CPF ***.***.*47-25`), a cidade e, na pessoa física, a data de nascimento, para distinguir homônimos. O número completo do documento nunca chega ao navegador. Depois de escolher a pessoa, define-se o papel e vincula-se.
- **CPF obrigatório para vincular**, com uma exceção: quem não tem CPF nem CNPJ no cadastro pode ser vinculado com a opção **Sem documento** marcada, sem justificativa. A linha da pessoa mostra então "Sem documento".
- **Réu** só aparece como papel quando a unidade tem o adicional Réus (módulo de Pessoas para varas criminais). Sem o adicional, o papel fica oculto. Réus de antes do adicional ficam numa lista própria, **Réus do cadastro anterior**, sem unificação automática com o cadastro de pessoas.
- **Alterar papel** e **desvincular** ficam no menu de cada linha. Ambos vão para a Auditoria, sem dados pessoais.
- **Situação** aparece na linha do réu e abre a **Situação prisional**. São dois níveis: o status **Réu preso** é da pessoa e existe enquanto houver ao menos uma prisão ativa; em cada processo ela está **presa** ou **solta**. Ali se registra a prisão por este processo (tipo, data, última decisão e unidade prisional), a prisão por outra Vara e o fim de cada uma, com data e motivo. A de outra Vara guarda a data da última conferência, porque o Law não recebe notícia da soltura. A prisão por outro processo da unidade só se altera por ele; se o perfil não pode abrir esse processo, a tela diz apenas que há prisão ativa.
- **Prioridades automáticas:** réu preso por este processo marca **Réu preso**; réu solto nele e preso por outro marca **Preso em outro processo**. O sistema põe, bloqueia e retira as duas. A marca de réu preso feita à mão antes desta regra permanece, com o aviso de identificar quem está preso, e passa a ser do sistema quando a prisão é registrada.
- Enquanto o réu estiver preso por este processo, não é possível mudar o papel dele nem removê-lo.
- Quem não pode cadastrar pessoas vê a mensagem "Ninguém com esse nome" sem o atalho para cadastrar.

### Tarefas
Mostra as tarefas ligadas **àquele número de processo**, e só elas, respeitando o sigilo.

### Prazos
Aba com os **prazos gerenciais abertos** das tarefas daquele CNJ (`work.read`), ordenados pela Agenda da unidade (atrasados, vencendo hoje e a vencer). O vencimento já considera dias sem expediente. Não substituem prazo processual. Quem não lê Expedições/Tarefas não vê a aba.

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
| Ver a seção Pessoas do card | `person.read` |

Os perfis padrão e o que cada um recebe estão em Sistema > Perfis.

## Regras do menu
O módulo aparece esmaecido, com aviso, se o plano da unidade não incluir Processos. As telas de Expedições exigem Processos habilitado: não existe Expedições sem Processos.
