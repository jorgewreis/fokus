/**
 * Modelos de expedição sugeridos por competência (Jorge, 29 e 30/12/2026). Os prazos citados nas notas foram lidos no texto do Planalto em 30/12/2026:
 * CPP, CPC, Lei 7.210/1984 (LEP) e Lei 9.099/1995; os de Família, Fazenda e Infância, em 31/12/2026: CPC, ECA, Leis 5.478/1968, 6.830/1980,
 * 8.560/1992, 12.016/2009, 12.153/2009 e 12.594/2012. O prazo de cada tarefa interna é proposta, e a unidade o ajusta antes de publicar.
 * São ponto de partida: só valem depois que a administração, a chefia ou a magistrada os confere e publica, e nada é gravado ao importar.
 *
 * A tarefa é `[nome, dias, extra]`, citada pelo nome, sempre o mesmo, para a unidade cadastrar cada uma só uma vez; em `extra`, `entry` e
 * `conditions` são os do modelo de expedição, com perguntas e opções contadas a partir de 1. `covers` traz outros nomes com que uma unidade já
 * pode ter o mesmo modelo. A sugestão que serve a mais de uma competência cita todas, sem repetir o texto.
 */
export const LAW_TEMPLATE_STAGES = Object.freeze({
  urgent: 'Prisão e medidas urgentes', start: 'Citação e resposta', hearing: 'Audiência e provas', jury: 'Plenário do Júri', decision: 'Sentença e recursos',
  enforcement: 'Cumprimento e execução', incident: 'Incidentes e cartas',
});

const suggested = (stage, competences, key, name, note, tasks, { questions = [], covers = [] } = {}) => Object.freeze({ key, stage, competences: Object.freeze(competences), name, note,
  tasks: Object.freeze(tasks.map(([title, dueInDays, extra = {}]) => Object.freeze({ title, dueInDays, ...extra }))),
  questions: Object.freeze(questions.map(([text, options]) => Object.freeze({ text, options: Object.freeze(options) }))), covers: Object.freeze(covers) });
const OPTIONAL = Object.freeze({ entry: 'optional' });
/** Na mesma vez da anterior: quem tem prazo em horas não espera uma tarefa que não depende dela. */
const TOGETHER = Object.freeze({ startsWithPrevious: true });
const OPTIONAL_TOGETHER = Object.freeze({ ...OPTIONAL, ...TOGETHER });
const answered = (question, option) => Object.freeze({ entry: 'conditional', conditions: Object.freeze([Object.freeze({ question, option })]) });

const CRIMINAL = ['criminal'];
const JURY = ['juri'];
const PENAL = ['criminal', 'juri'];
const PENAL_AND_SENTENCE = ['criminal', 'juri', 'execucao_penal'];
const SENTENCE = ['execucao_penal'];
const SMALL_CRIMES = ['juizado_criminal'];
const SMALL_CLAIMS = ['juizado_civel'];
const CIVIL = ['civel'];
const FAMILY = ['familia'];
const TREASURY = ['fazenda_publica'];
const SMALL_TREASURY = ['juizado_fazenda'];
const YOUTH = ['infancia'];
/** Os modelos do procedimento comum servem às varas que seguem o CPC; os da execução privada, à cível e à de família. */
const CIVIL_COURTS = ['civel', 'familia', 'fazenda_publica'];
const CIVIL_AND_FAMILY = ['civel', 'familia'];
const CIVIL_AND_TREASURY = ['civel', 'fazenda_publica'];
const ALL_CIVIL = ['civel', 'familia', 'fazenda_publica', 'infancia'];
const SMALL_CLAIMS_AND_TREASURY = ['juizado_civel', 'juizado_fazenda'];

/*
 * Vara criminal: oito modelos têm a estrutura dos que a 1ª Vara Crime de Ilhéus já usava (`covers` guarda o nome deles), sem os nomes de órgãos da Bahia.
 * Os demais seguem o rito do CPP.
 */
const penal = [
  suggested('urgent', PENAL, 'criminal_custodia', 'Audiência de custódia',
    'A audiência é feita em até 24 horas da prisão, por videoconferência; presencial, só por decisão justificada (CPP, art. 310, caput e § 13). Antes dela, a secretaria confere os processos criminais do preso e informa ao juiz a citação pendente (§ 7º). O sistema conta no mínimo 1 dia por tarefa: as que preparam a audiência são feitas ao mesmo tempo.',
    [['Expedir certidão de antecedentes criminais', 1], ['Conferir citações pendentes em outros processos', 1, TOGETHER], ['Criar evento de auto de prisão em flagrante', 1, TOGETHER], ['Criar evento de audiência de custódia', 1, TOGETHER],
      ['Enviar documentos por e-mail', 1], ['Juntar termo de envio', 1], ['Comunicar ofendido', 1, OPTIONAL]]),
  suggested('urgent', PENAL, 'criminal_prisao', 'Mandado de prisão',
    'O mandado é registrado de imediato no banco do CNJ (CPP, art. 289-A). Cumprida a prisão provisória, há audiência de custódia em 24 horas (art. 3º-B, § 1º). O preso em outra comarca é removido em até 30 dias (art. 289, § 3º), e o ofendido é comunicado da prisão (art. 201, § 2º).',
    [['Expedir mandado de prisão', 1], ['Registrar mandado no banco do CNJ', 1], ['Comunicar autoridade policial', 1], ['Comunicar ofendido', 1, OPTIONAL]]),
  suggested('urgent', PENAL_AND_SENTENCE, 'criminal_soltura', 'Alvará de soltura',
    'O réu só sai se não estiver preso por outro motivo. O ofendido é comunicado da saída (CPP, art. 201, § 2º).',
    [['Conferir outros mandados de prisão', 1], ['Expedir alvará de soltura', 1], ['Enviar alvará ao estabelecimento penal', 1], ['Certificar cumprimento', 1], ['Comunicar ofendido', 1]]),
  suggested('urgent', PENAL, 'criminal_preventiva', 'Revisão da prisão preventiva',
    'Quem decretou a preventiva revê a necessidade dela a cada 90 dias, de ofício, sob pena de tornar a prisão ilegal (CPP, art. 316, parágrafo único). A lista Réus presos avisa a data.',
    [['Conferir situação do preso', 1], ['Abrir vista ao Ministério Público', 2, OPTIONAL], ['Intimar a defesa', 2, OPTIONAL_TOGETHER], ['Fazer conclusão', 1], ['Intimar da decisão', 2]]),
  suggested('urgent', CRIMINAL, 'criminal_protetivas', 'Concessão de medidas protetivas',
    'O registro no banco de dados do CNJ é imediato, e a força policial pode ser requisitada a qualquer momento (Lei 11.340/2006, arts. 38-A e 22, § 3º). Também cabem nos crimes contra a dignidade sexual (CPP, art. 350-A). Pela urgência, mandados e ofícios são feitos ao mesmo tempo. Repita o ofício para cada órgão que recebe a decisão.',
    [['Expedir mandado de medida protetiva de urgência', 1], ['Expedir mandado de intimação', 1, TOGETHER], ['Expedir ofício encaminhando decisão', 1, TOGETHER],
      ['Expedir ofício solicitando efetivo policial', 1, OPTIONAL_TOGETHER], ['Expedir mandado de monitoramento eletrônico', 1, OPTIONAL_TOGETHER], ['Enviar informações à central de monitoração eletrônica', 1, OPTIONAL], ['Enviar decisão ao Cejusc', 2], ['Juntar termo de envio', 2],
      ['Certificar cumprimento da medida protetiva', 5], ['Certificar cumprimento do monitoramento eletrônico', 5, OPTIONAL]]),

  suggested('start', CRIMINAL, 'criminal_citacao', 'Citação e resposta à acusação',
    'Nos ritos ordinário e sumário, o acusado responde em 10 dias (CPP, art. 396). Sem resposta ou sem defensor, o juiz nomeia um, com vista por 10 dias (art. 396-A, § 2º). O réu preso é citado pessoalmente (art. 360), e o que se oculta, com hora certa (art. 362).',
    [['Expedir mandado de citação', 5], ['Aguardar resposta à acusação', 10], ['Intimar defensor nomeado', 2, OPTIONAL], ['Aguardar resposta do defensor nomeado', 10, OPTIONAL], ['Abrir vista ao Ministério Público', 5, OPTIONAL], ['Fazer conclusão', 2]]),
  suggested('start', JURY, 'juri_citacao', 'Citação e resposta à acusação no Júri',
    'O acusado responde em 10 dias. Sem resposta, o juiz nomeia defensor, que tem até 10 dias (CPP, arts. 406 e 408). A acusação é ouvida em 5 dias sobre preliminares e documentos (art. 409).',
    [['Expedir mandado de citação', 5], ['Aguardar resposta à acusação', 10], ['Intimar defensor nomeado', 2, OPTIONAL], ['Aguardar resposta do defensor nomeado', 10, OPTIONAL], ['Abrir vista ao Ministério Público', 5], ['Fazer conclusão', 2]]),
  suggested('start', PENAL, 'criminal_edital', 'Publicação de edital',
    'O edital de citação tem prazo de 15 dias (CPP, art. 361). O de intimação da sentença, de 90 dias se a pena privativa de liberdade for de 1 ano ou mais, e de 60 dias nos outros casos (art. 392, § 1º).',
    [['Expedir edital de citação', 5, answered(1, 1)], ['Expedir edital de intimação', 5, answered(1, 2)], ['Expedir edital de notificação', 5, answered(1, 3)],
      ['Aguardar decurso do prazo de 15 dias', 15, answered(2, 1)], ['Aguardar decurso do prazo de 60 dias', 60, answered(2, 2)], ['Aguardar decurso do prazo de 90 dias', 90, answered(2, 3)], ['Certificar decurso do prazo', 2]],
    { questions: [['Qual é o edital?', ['Citação', 'Intimação', 'Notificação']], ['Qual é o prazo do edital?', ['15 dias', '60 dias', '90 dias']]], covers: ['Publicar Edital'] }),
  suggested('start', PENAL, 'criminal_suspensao_edital', 'Suspensão por citação em edital',
    'Se o citado por edital não comparece nem constitui advogado, ficam suspensos o processo e a prescrição (CPP, art. 366). Se ele aparecer, o processo segue (art. 363, § 4º). Registre a suspensão também na aba Imputações.',
    [['Certificar falta de comparecimento', 2], ['Abrir vista ao Ministério Público', 5], ['Fazer conclusão', 2], ['Incluir na lista de controle', 2], ['Pesquisar endereço do réu', 90]]),
  suggested('start', CRIMINAL, 'criminal_funcionario', 'Notificação prévia de funcionário público',
    'Nos crimes funcionais afiançáveis, o acusado é notificado para responder em 15 dias antes do recebimento da denúncia (CPP, art. 514). Só depois é citado (art. 517).',
    [['Expedir mandado de notificação', 5], ['Aguardar resposta preliminar', 15], ['Fazer conclusão', 2]]),
  suggested('start', CRIMINAL, 'criminal_queixa', 'Reconciliação em calúnia ou injúria',
    'Antes de receber a queixa, o juiz ouve querelante e querelado, em separado e sem advogados, para tentar a reconciliação (CPP, art. 520). Havendo desistência assinada, a queixa é arquivada (art. 522).',
    [['Agendar ato', 5], ['Expedir mandado de intimação', 5], ['Juntar termo de audiência', 2], ['Fazer conclusão', 2]]),

  suggested('hearing', PENAL, 'criminal_audiencia', 'Audiência de instrução',
    'Prazo máximo de 60 dias no rito ordinário e de 30 no sumário (CPP, arts. 400 e 531); no Júri, a primeira fase termina em 90 (art. 412). São até 8 testemunhas por parte, ou 5 no sumário (arts. 401, 406 e 532). O preso é requisitado (art. 399, § 1º), o militar também (art. 221, § 2º), e o ofendido é comunicado da data (art. 201, § 2º).',
    [['Agendar ato', 5], ['Expedir mandado de intimação', 5], ['Intimar acusação e defesa', 2, TOGETHER], ['Comunicar ofendido', 2, TOGETHER], ['Requisitar réu preso', 2, OPTIONAL_TOGETHER], ['Requisitar policiais e militares', 2, OPTIONAL_TOGETHER],
      ['Expedir carta precatória', 5, OPTIONAL_TOGETHER], ['Conferir intimações', 5], ['Juntar termo de audiência', 2]]),
  suggested('hearing', CRIMINAL, 'criminal_memoriais', 'Alegações finais por memorial',
    'Em caso complexo, ou com diligência pendente, as partes apresentam memoriais em 5 dias sucessivos, e a sentença sai em 10 dias (CPP, arts. 403, § 3º, e 404, parágrafo único).',
    [['Cumprir diligências deferidas', 10, OPTIONAL], ['Abrir vista ao Ministério Público', 5], ['Intimar a defesa', 5], ['Fazer conclusão', 1]]),

  suggested('jury', JURY, 'juri_pronuncia', 'Intimação da pronúncia',
    'O acusado, o defensor nomeado e o Ministério Público são intimados pessoalmente; o acusado solto que não for encontrado, por edital (CPP, art. 420). O recurso é de 5 dias (arts. 581, IV, e 586).',
    [['Abrir vista ao Ministério Público', 2], ['Expedir mandado de intimação', 5, TOGETHER], ['Intimar a defesa', 2, TOGETHER], ['Expedir edital de intimação', 5, OPTIONAL], ['Aguardar prazo de recurso', 5], ['Certificar preclusão da pronúncia', 2], ['Incluir na lista de controle', 2]]),
  suggested('jury', JURY, 'juri_preparacao', 'Preparação para o plenário',
    'Acusação e defesa têm 5 dias para indicar até 5 testemunhas, juntar documentos e pedir diligências (CPP, art. 422). O juiz decide, faz o relatório e manda incluir o processo na pauta (art. 423). Réu preso tem preferência (art. 429).',
    [['Intimar acusação e defesa', 2], ['Aguardar rol de testemunhas', 5], ['Fazer conclusão', 2], ['Cumprir diligências deferidas', 15, OPTIONAL], ['Incluir na pauta de julgamento', 5]]),
  suggested('jury', JURY, 'juri_sessao', 'Sessão de julgamento do Júri',
    'O sorteio dos 25 jurados é feito entre o 15º e o 10º dia útil antes da reunião (CPP, art. 433). A pauta e a relação dos jurados são afixadas (arts. 429, § 1º, e 435), e cada jurado do Conselho recebe cópia da pronúncia e do relatório (art. 472). Documento novo só é lido se juntado com 3 dias úteis de antecedência (art. 479). Ajuste os prazos à data da sessão.',
    [['Intimar Ministério Público, OAB e Defensoria para o sorteio', 5], ['Sortear jurados', 1], ['Convocar jurados', 2], ['Afixar pauta e relação dos jurados', 2, TOGETHER], ['Expedir mandado de intimação', 5, TOGETHER], ['Comunicar ofendido', 2, TOGETHER],
      ['Requisitar réu preso', 2, OPTIONAL_TOGETHER], ['Conferir intimações', 5], ['Separar cópias para os jurados', 2], ['Lavrar ata da sessão', 1]]),
  suggested('jury', JURY, 'juri_resultado', 'Providências depois do plenário',
    'A condenação pelo Júri pode ser executada de imediato, qualquer que seja a pena (STF, Tema 1.068), conforme a decisão do juiz. Na absolvição, o réu é solto, se não estiver preso por outro motivo (CPP, art. 492, II). A apelação é de 5 dias (art. 593). Marque o alvará ou o mandado.',
    [['Expedir alvará de soltura', 1, OPTIONAL], ['Expedir mandado de prisão', 1, OPTIONAL], ['Expedir guia de recolhimento', 2, OPTIONAL], ['Comunicar ofendido', 2], ['Aguardar prazo de apelação', 5], ['Certificar trânsito em julgado', 2, OPTIONAL]]),
  suggested('jury', JURY, 'juri_lista', 'Lista anual de jurados',
    'A lista geral é publicada até 10 de outubro e pode mudar, por reclamação, até 10 de novembro, quando sai a definitiva (CPP, art. 426). Quem integrou o Conselho nos 12 meses anteriores fica fora (§ 4º). O tamanho depende da população da comarca (art. 425).',
    [['Requisitar indicações de jurados', 30], ['Conferir quem fica fora da lista', 5], ['Publicar lista geral', 5], ['Aguardar prazo de reclamação', 30], ['Publicar lista definitiva', 2]]),

  suggested('decision', PENAL, 'criminal_sentenca', 'Intimação da sentença',
    'O Ministério Público tem ciência em 3 dias da publicação (CPP, art. 390), e o ofendido é comunicado (art. 201, § 2º). O réu preso é intimado pessoalmente; o solto, ele ou o defensor constituído (art. 392). A apelação é de 5 dias (art. 593); na intimação por edital, corre depois do prazo dele.',
    [['Abrir vista ao Ministério Público', 3], ['Expedir mandado de intimação', 5, TOGETHER], ['Intimar a defesa', 2, TOGETHER], ['Comunicar ofendido', 5, TOGETHER], ['Aguardar prazo de apelação', 5], ['Certificar trânsito em julgado', 2, OPTIONAL]], { covers: ['Intimação Sentença'] }),
  suggested('decision', PENAL, 'criminal_apelacao', 'Apelação criminal',
    'Interposta em 5 dias (CPP, art. 593), tem razões e contrarrazões em 8 dias cada, 3 para o assistente (art. 600), e sobe em 5 (art. 601). O ofendido não habilitado apela em 15 dias, contados do fim do prazo do Ministério Público (art. 598).',
    [['Certificar tempestividade', 2], ['Fazer conclusão', 1], ['Aguardar razões', 8, OPTIONAL], ['Aguardar contrarrazões', 8], ['Enviar autos ao tribunal', 5]]),
  suggested('decision', PENAL, 'criminal_rese', 'Recurso em sentido estrito',
    'Interposto em 5 dias (CPP, art. 586), tem razões e resposta em 2 dias cada (art. 588). O juiz mantém ou reforma a decisão em 2 dias (art. 589), e o recurso é apresentado ao tribunal em 5 (art. 591). O traslado, quando houver, é feito em 5 dias (art. 587).',
    [['Certificar tempestividade', 2], ['Extrair traslado', 5, OPTIONAL], ['Aguardar razões', 2], ['Aguardar resposta ao recurso', 2], ['Fazer conclusão', 1], ['Enviar autos ao tribunal', 5]]),

  suggested('enforcement', PENAL, 'criminal_guia', 'Guia de recolhimento',
    'Depois do trânsito em julgado, se o réu estiver ou vier a ser preso (Lei 7.210/1984, art. 105). O Ministério Público tem ciência da guia (art. 106, § 1º), e o estabelecimento passa recibo, que é juntado (art. 107, § 1º). O quadro Dados para a Guia, na ficha do processo, reúne a sentença e a multa.',
    [['Certificar trânsito em julgado', 2], ['Conferir dados para a Guia', 2], ['Expedir guia de recolhimento', 2], ['Abrir vista ao Ministério Público', 2], ['Enviar guia ao juízo da execução', 2], ['Juntar recibo da guia', 5]]),
  suggested('enforcement', PENAL, 'criminal_condenacao', 'Comunicação da condenação',
    'Começa depois do trânsito em julgado: a condenação suspende os direitos políticos enquanto durarem seus efeitos (Constituição, art. 15, III), e a comunicação à Justiça Eleitoral é feita pelo Infodip.',
    [['Cadastrar condenação no Infodip', 5], ['Juntar termo de envio', 2], ['Expedir ofício informando condenação ao órgão de identificação', 5]], { covers: ['Condenação TRE'] }),
  suggested('enforcement', PENAL, 'criminal_bens', 'Destinação de bens apreendidos',
    'Até o trânsito em julgado, o bem que interessa ao processo não é devolvido (CPP, art. 118). Passados 90 dias dele sem reclamação, vai a leilão (art. 123). Instrumentos do crime perdidos são inutilizados ou recolhidos a museu (art. 124).',
    [['Conferir bens apreendidos', 5], ['Aguardar prazo de reclamação', 90], ['Fazer conclusão', 2], ['Cumprir destinação dos bens', 10], ['Juntar e certificar', 2]]),
  suggested('enforcement', PENAL_AND_SENTENCE, 'criminal_baixa', 'Baixa no órgão de identificação',
    'Pede ao órgão estadual a baixa do registro, conforme a decisão que encerrou o processo ou a restrição. A lei não fixa prazo para o envio.',
    [['Expedir ofício solicitando baixa ao órgão de identificação', 5], ['Enviar ofício por e-mail', 2], ['Juntar termo de envio', 2]], { covers: ['Baixa Cedep'] }),

  suggested('incident', PENAL_AND_SENTENCE, 'criminal_carta_expedida', 'Carta precatória expedida',
    'A precatória para ouvir testemunha tem prazo razoável, fixado pelo juiz, e não suspende a instrução. As partes são intimadas, e a oitiva pode ser por videoconferência (CPP, art. 222). Ajuste a espera ao prazo da carta.',
    [['Expedir carta precatória', 5], ['Enviar carta precatória', 2], ['Intimar acusação e defesa', 2, OPTIONAL_TOGETHER], ['Juntar termo de envio', 2], ['Aguardar cumprimento pelo juízo deprecado', 60], ['Juntar carta precatória devolvida', 2]], { covers: ['Carta Expedida'] }),
  suggested('incident', PENAL_AND_SENTENCE, 'criminal_carta_recebida', 'Carta precatória recebida',
    'Se o oficial certificar que o réu se oculta para não ser citado, a carta é devolvida imediatamente (CPP, art. 355, § 2º). Se ele estiver em outra comarca, a carta segue para lá, havendo tempo (§ 1º). Marque o mandado que a carta pede.',
    [['Expedir mandado de citação', 5, OPTIONAL], ['Expedir mandado de intimação', 5, OPTIONAL], ['Aguardar cumprimento pelo oficial de justiça', 30], ['Devolver carta precatória', 2], ['Juntar termo de envio', 2]], { covers: ['Carta Recebida'] }),
  suggested('incident', CRIMINAL, 'criminal_anpp', 'Homologação de acordo de não persecução penal',
    'O juiz ouve o investigado, com o defensor, em audiência (CPP, art. 28-A, § 4º). Homologado, os autos voltam ao Ministério Público, que inicia a execução no juízo da execução penal (§ 6º), e a vítima é intimada (§ 9º). Cumprido o acordo, a punibilidade é extinta (§ 13).',
    [['Agendar ato', 5], ['Intimar acusação e defesa', 5], ['Fazer conclusão', 2], ['Devolver autos ao Ministério Público', 2], ['Comunicar ofendido', 5, TOGETHER]]),
  suggested('incident', PENAL, 'criminal_restituicao', 'Restituição de coisa apreendida',
    'Havendo dúvida sobre o direito, o pedido é autuado em apartado, com 5 dias para a prova (CPP, art. 120, § 1º). O Ministério Público é sempre ouvido (§ 3º).',
    [['Autuar em apartado', 2, OPTIONAL], ['Intimar requerente para a prova', 5, OPTIONAL], ['Abrir vista ao Ministério Público', 5], ['Fazer conclusão', 2], ['Lavrar termo de restituição', 5, OPTIONAL], ['Juntar e certificar', 2]]),
  suggested('incident', PENAL, 'criminal_insanidade', 'Incidente de insanidade mental',
    'Corre em apartado, com curador nomeado e a ação penal suspensa, salvo diligência urgente (CPP, arts. 149, § 2º, e 153). O exame dura até 45 dias, prorrogáveis a pedido dos peritos (art. 150, § 1º). Entregue o laudo, o incidente é apensado.',
    [['Autuar em apartado', 2], ['Intimar curador ou defensor', 2], ['Intimar acusação e defesa', 5], ['Requisitar exame', 2], ['Aguardar laudo', 45], ['Intimar acusação e defesa', 5], ['Fazer conclusão', 2], ['Apensar ao processo principal', 1]]),
];

const smallCrimes = [
  suggested('start', SMALL_CRIMES, 'jecrim_audiencia_preliminar', 'Intimação para audiência preliminar',
    'A intimação do autor do fato diz que ele deve comparecer com advogado e que, na falta, será designado defensor público (Lei 9.099/1995, art. 68).',
    [['Agendar ato', 3], ['Preparar documento', 5], ['Conferir documento', 2], ['Assinar documento', 2], ['Enviar documento', 2], ['Aguardar retorno', 15], ['Juntar e certificar', 2]]),
  suggested('hearing', SMALL_CRIMES, 'jecrim_instrucao', 'Audiência de instrução no Juizado Criminal',
    'O acusado ausente é citado e avisado de que deve levar as testemunhas ou pedir a intimação delas até 5 dias antes (Lei 9.099/1995, art. 78, § 1º). A defesa responde na própria audiência, antes do recebimento da denúncia (art. 81). Quem não é encontrado para a citação passa ao juízo comum (art. 66, parágrafo único).',
    [['Agendar ato', 3], ['Expedir mandado de citação', 5], ['Intimar vítima e responsável civil', 5, TOGETHER], ['Intimar testemunhas', 5, OPTIONAL_TOGETHER], ['Abrir vista ao Ministério Público', 2, TOGETHER], ['Conferir intimações', 5], ['Juntar termo de audiência', 2]]),
  suggested('decision', SMALL_CRIMES, 'jecrim_apelacao', 'Apelação à turma recursal criminal',
    'A apelação já traz as razões e é de 10 dias, contados da ciência. O recorrido responde em 10 dias (Lei 9.099/1995, art. 82).',
    [['Certificar tempestividade', 2], ['Intimar recorrido', 2], ['Aguardar resposta ao recurso', 10], ['Enviar autos à turma recursal', 2]]),
  suggested('enforcement', SMALL_CRIMES, 'jecrim_transacao', 'Acompanhamento de transação penal',
    'Começa depois da decisão que aplica a pena restritiva ou a multa (Lei 9.099/1995, art. 76, § 4º). Ajuste a espera ao prazo do acordo.',
    [['Incluir na lista de controle', 2], ['Aguardar cumprimento', 90], ['Certificar cumprimento', 5], ['Abrir vista ao Ministério Público', 5], ['Fazer conclusão', 2]]),
  suggested('enforcement', SMALL_CRIMES, 'jecrim_suspensao', 'Acompanhamento de suspensão condicional do processo',
    'O período de prova vai de 2 a 4 anos, com comparecimento mensal entre as condições (Lei 9.099/1995, art. 89). A espera sugerida é a do período mínimo.',
    [['Incluir na lista de controle', 2], ['Aguardar fim do período de prova', 730], ['Certificar cumprimento', 5], ['Abrir vista ao Ministério Público', 5], ['Fazer conclusão', 2]]),
  suggested('enforcement', SMALL_CRIMES, 'jecrim_extincao', 'Extinção da punibilidade por cumprimento',
    'Começa depois da sentença. A apelação é de 10 dias, contados da ciência (Lei 9.099/1995, art. 82, § 1º).',
    [['Intimar da sentença', 5], ['Aguardar prazo de apelação', 10], ['Certificar trânsito em julgado', 2], ['Comunicar aos órgãos de identificação', 5], ['Arquivar', 2]]),
];

const sentence = [
  suggested('enforcement', SENTENCE, 'exec_inicio', 'Início da execução da pena',
    'A guia traz a denúncia, a sentença, a certidão do trânsito em julgado e a data de término da pena (Lei 7.210/1984, art. 106), e o condenado tem ciência dela (art. 107, § 1º). Onde a execução tramita no SEEU, o cálculo da pena é feito nele.',
    [['Conferir guia de recolhimento', 2], ['Pedir complementação da guia', 5, OPTIONAL], ['Cadastrar execução no SEEU', 2, OPTIONAL], ['Conferir outras condenações', 5], ['Dar ciência da guia ao condenado', 5], ['Fazer conclusão', 2], ['Incluir na lista de controle', 2]]),
  suggested('enforcement', SENTENCE, 'exec_beneficio', 'Progressão de regime ou livramento condicional',
    'A progressão pede atestado de boa conduta e exame criminológico, com manifestação do Ministério Público e da defesa (Lei 7.210/1984, art. 112, §§ 1º e 2º); o livramento, também a do Conselho Penitenciário (art. 131), e termina com a carta de livramento (art. 136). As partes são ouvidas em 3 dias (art. 196).',
    [['Requisitar atestado de conduta', 5], ['Requisitar exame criminológico', 30, answered(1, 1)], ['Requisitar parecer do Conselho Penitenciário', 15, answered(1, 2)], ['Abrir vista ao Ministério Público', 3], ['Intimar a defesa', 3], ['Fazer conclusão', 2],
      ['Comunicar decisão ao estabelecimento penal', 1], ['Expedir carta de livramento', 2, answered(1, 2)], ['Intimar da decisão', 5], ['Atualizar lista de controle', 2]],
    { questions: [['Qual é o benefício?', ['Progressão de regime', 'Livramento condicional']]] }),
  suggested('enforcement', SENTENCE, 'exec_saida', 'Saída temporária',
    'Depende de comportamento adequado, de 1/6 da pena para o primário e 1/4 para o reincidente, e de manifestação do Ministério Público e da administração penitenciária (Lei 7.210/1984, art. 123). Hoje serve só para frequência a curso (art. 122, II).',
    [['Requisitar informação ao estabelecimento penal', 5], ['Abrir vista ao Ministério Público', 3], ['Fazer conclusão', 2], ['Comunicar decisão ao estabelecimento penal', 1], ['Intimar da decisão', 5]]),
  suggested('enforcement', SENTENCE, 'exec_remicao', 'Remição de pena',
    'Conta-se 1 dia de pena por 3 de trabalho ou por 12 horas de estudo, estas divididas em 3 dias no mínimo (Lei 7.210/1984, art. 126, § 1º). O estabelecimento envia o registro todo mês, e o condenado recebe a relação dos dias remidos (art. 129).',
    [['Conferir registro de trabalho e estudo', 5], ['Abrir vista ao Ministério Público', 3], ['Intimar a defesa', 3], ['Fazer conclusão', 2], ['Atualizar cálculo de pena', 2], ['Entregar relação dos dias remidos', 5]]),
  suggested('enforcement', SENTENCE, 'exec_falta', 'Falta grave e regressão de regime',
    'O condenado é ouvido antes da regressão por crime doloso, falta grave ou descumprimento do regime aberto (Lei 7.210/1984, art. 118, § 2º). A falta grave interrompe o prazo da progressão (art. 112, § 6º).',
    [['Juntar procedimento disciplinar', 2], ['Agendar ato', 5], ['Requisitar apresentação do preso', 2, OPTIONAL], ['Abrir vista ao Ministério Público', 3], ['Intimar a defesa', 3], ['Fazer conclusão', 2], ['Atualizar cálculo de pena', 2]]),
  suggested('enforcement', SENTENCE, 'exec_restritiva', 'Fiscalização de pena restritiva de direitos',
    'O condenado é intimado da entidade, dos dias e do horário, e a execução começa no primeiro comparecimento (Lei 7.210/1984, art. 149). A entidade envia relatório mensal e comunica a qualquer tempo a ausência ou a falta (art. 150). Repita a espera a cada mês, até o fim da pena.',
    [['Expedir ofício à entidade', 5], ['Intimar condenado', 5], ['Incluir na lista de controle', 2], ['Aguardar relatório mensal', 30], ['Certificar cumprimento', 5]]),
  suggested('enforcement', SENTENCE, 'exec_sursis', 'Suspensão condicional da pena',
    'As condições são lidas ao condenado em audiência (Lei 7.210/1984, art. 160), e dela corre o prazo (art. 158). Se, intimado pessoalmente ou por edital de 20 dias, ele faltar sem justificativa, a suspensão fica sem efeito (art. 161).',
    [['Agendar ato', 5], ['Intimar condenado', 5], ['Expedir edital de intimação', 20, OPTIONAL], ['Juntar termo de audiência', 2], ['Comunicar entidade fiscalizadora', 5], ['Incluir na lista de controle', 2]]),
  suggested('enforcement', SENTENCE, 'exec_multa', 'Execução da pena de multa',
    'O condenado é citado para pagar ou nomear bens à penhora em 10 dias (Lei 7.210/1984, art. 164). A multa pode ser descontada do salário ou parcelada (arts. 168 e 169). Penhorado imóvel, os autos vão ao juízo cível (art. 165).',
    [['Expedir mandado de citação', 5], ['Aguardar pagamento ou nomeação de bens', 10], ['Certificar decurso do prazo', 2], ['Expedir mandado de penhora e avaliação', 5, OPTIONAL], ['Fazer conclusão', 2]]),
  suggested('enforcement', SENTENCE, 'exec_seguranca', 'Medida de segurança e cessação da periculosidade',
    'O estabelecimento envia relatório e laudo psiquiátrico até 1 mês antes do fim do prazo mínimo. Ministério Público e curador ou defensor são ouvidos em 3 dias cada, e o juiz decide em 5 (Lei 7.210/1984, art. 175). A ordem de desinternação depende do trânsito em julgado (art. 179).',
    [['Conferir guia de internação ou tratamento', 2], ['Requisitar relatório e laudo psiquiátrico', 30], ['Abrir vista ao Ministério Público', 3], ['Intimar curador ou defensor', 3], ['Fazer conclusão', 1], ['Expedir ordem de desinternação', 1, OPTIONAL], ['Intimar da decisão', 5]]),
  suggested('enforcement', SENTENCE, 'exec_indulto', 'Indulto ou comutação',
    'Anexado o decreto, o juiz declara extinta a pena ou ajusta a execução, no caso de comutação (Lei 7.210/1984, arts. 192 e 193).',
    [['Juntar cópia do decreto', 2], ['Requisitar informação ao estabelecimento penal', 5], ['Abrir vista ao Ministério Público', 3], ['Intimar a defesa', 3], ['Fazer conclusão', 2], ['Atualizar cálculo de pena', 2, OPTIONAL], ['Intimar da decisão', 5]]),
  suggested('enforcement', SENTENCE, 'exec_extincao', 'Extinção da pena',
    'Cumprida ou extinta a pena, o condenado é solto por alvará, se não estiver preso por outro motivo (Lei 7.210/1984, art. 109). Com o fim dos efeitos da condenação, voltam os direitos políticos (Constituição, art. 15, III).',
    [['Abrir vista ao Ministério Público', 3], ['Fazer conclusão', 2], ['Expedir alvará de soltura', 1, OPTIONAL], ['Intimar da sentença', 5], ['Comunicar à Justiça Eleitoral', 5], ['Comunicar aos órgãos de identificação', 5], ['Arquivar', 2]]),
];

const smallClaims = [
  suggested('start', SMALL_CLAIMS, 'jec_citacao', 'Citação e audiência de conciliação no Juizado',
    'A sessão de conciliação é marcada para 15 dias depois do registro do pedido (Lei 9.099/1995, art. 16). A citação é por correspondência ou, quando necessário, por oficial de justiça, sem mandado; não há citação por edital (art. 18).',
    [['Agendar ato', 1], ['Expedir carta de citação', 2, answered(1, 1)], ['Encaminhar citação ao oficial de justiça', 2, answered(1, 2)], ['Aguardar retorno', 10], ['Juntar e certificar', 2]],
    { questions: [['Como será a citação?', ['Correspondência', 'Oficial de justiça']]] }),
  suggested('decision', SMALL_CLAIMS, 'jec_recurso', 'Recurso à turma recursal',
    'O recurso é de 10 dias da ciência da sentença, o preparo é feito nas 48 horas seguintes à interposição, e a resposta é de 10 dias (Lei 9.099/1995, art. 42). No recurso, as partes precisam de advogado (art. 41, § 2º).',
    [['Certificar tempestividade e preparo', 3], ['Intimar recorrido', 2], ['Aguardar resposta ao recurso', 10], ['Juntar e certificar', 2], ['Enviar autos à turma recursal', 2]]),
  suggested('enforcement', SMALL_CLAIMS_AND_TREASURY, 'jec_acordo', 'Homologação e acompanhamento de acordo',
    'O acordo homologado vale como título executivo (Lei 9.099/1995, art. 22, § 1º), e não cabe recurso da sentença que o homologa (art. 41). Ajuste a espera à última parcela.',
    [['Fazer conclusão', 2], ['Intimar da sentença', 5], ['Incluir na lista de controle', 2], ['Aguardar cumprimento', 60], ['Certificar cumprimento', 5], ['Arquivar', 2]]),
  suggested('enforcement', SMALL_CLAIMS, 'jec_penhora', 'Cumprimento de sentença e penhora',
    'A execução da sentença começa a pedido, sem nova citação, e o cálculo é feito por servidor (Lei 9.099/1995, art. 52, II e IV). Na execução de título extrajudicial, a penhora é seguida de audiência de conciliação (art. 53, § 1º).',
    [['Atualizar cálculo', 5], ['Pesquisar bens', 5], ['Expedir mandado de penhora e avaliação', 5], ['Aguardar cumprimento pelo oficial de justiça', 20], ['Intimar da penhora', 3], ['Juntar e certificar', 2]]),
  suggested('enforcement', SMALL_CLAIMS, 'jec_sem_bens', 'Extinção por falta de devedor ou de bens',
    'Sem o devedor ou sem bens penhoráveis, o processo é extinto de imediato, com devolução dos documentos ao autor (Lei 9.099/1995, art. 53, § 4º). A certidão de crédito é prática das unidades, não exigência da lei.',
    [['Certificar diligências', 2], ['Fazer conclusão', 2], ['Intimar da sentença', 5], ['Devolver documentos ao autor', 5], ['Expedir certidão de crédito', 5, OPTIONAL], ['Arquivar', 2]]),
];

/** Prazos em dias úteis (CPC, art. 219). A Defensoria tem o dobro (art. 186), contado no prazo marcado como da defesa. O do ente público e o do Ministério Público (arts. 180 e 183)
 * também, no prazo marcado como deles, salvo quando a lei fixa prazo próprio. */
const civil = [
  suggested('urgent', CIVIL_COURTS, 'civel_tutela', 'Cumprimento de tutela de urgência',
    'O autor fornece os meios para a citação em 5 dias (CPC, art. 302, II). Na tutela antecipada antecedente, ele adita a inicial em 15 dias (art. 303, § 1º, I); na cautelar antecedente, o réu contesta em 5 dias, e o pedido principal vem em 30 dias da efetivação (arts. 306 e 308).',
    [['Expedir mandado de cumprimento', 1], ['Expedir ofício encaminhando decisão', 1, OPTIONAL_TOGETHER], ['Aguardar cumprimento pelo oficial de justiça', 5], ['Juntar e certificar', 1], ['Aguardar aditamento da inicial', 15, answered(1, 2)], ['Aguardar pedido principal', 30, answered(1, 3)], ['Fazer conclusão', 1]],
    { questions: [['Como a tutela foi pedida?', ['Dentro do processo', 'Antecipada antecedente', 'Cautelar antecedente']]] }),
  suggested('urgent', CIVIL_AND_TREASURY, 'civel_possessoria', 'Liminar de manutenção ou reintegração de posse',
    'Concedida ou não a liminar, o autor promove a citação em 5 dias, e o réu contesta em 15 (CPC, art. 564). Contra ente público, o representante judicial é ouvido antes (art. 562, parágrafo único). No litígio coletivo de mais de ano e dia, há audiência de mediação em até 30 dias, com intimação do Ministério Público (art. 565).',
    [['Expedir mandado de manutenção ou reintegração', 2], ['Aguardar cumprimento pelo oficial de justiça', 10], ['Expedir mandado de citação', 5], ['Intimar Ministério Público e Defensoria', 2, OPTIONAL], ['Aguardar contestação', 15], ['Certificar decurso do prazo', 1]]),

  suggested('start', CIVIL_COURTS, 'civel_emenda', 'Emenda da petição inicial',
    'O autor emenda ou completa a inicial em 15 dias, sob pena de indeferimento (CPC, art. 321). Sem o pagamento das custas em 15 dias, a distribuição é cancelada (art. 290).',
    [['Intimar o autor', 2], ['Aguardar emenda', 15], ['Certificar decurso do prazo', 1], ['Fazer conclusão', 1]]),
  suggested('start', CIVIL, 'civel_citacao', 'Citação e audiência de conciliação',
    'A audiência é marcada com 30 dias de antecedência, e o réu é citado com 20 (CPC, art. 334). A citação é de preferência eletrônica, feita em 2 dias úteis; sem confirmação em 3, segue por correio, oficial ou edital (art. 246). O edital tem prazo de 20 a 60 dias (art. 257, III). A contestação é de 15 dias (art. 335).',
    [['Agendar ato', 2], ['Intimar o autor', 2, TOGETHER], ['Enviar citação eletrônica', 2, answered(1, 1)], ['Aguardar confirmação da citação eletrônica', 3, answered(1, 1)], ['Expedir carta de citação', 2, answered(1, 2)], ['Expedir mandado de citação', 2, answered(1, 3)], ['Publicar edital', 5, answered(1, 4)],
      ['Aguardar prazo do edital', 20, answered(1, 4)], ['Juntar e certificar', 1], ['Aguardar contestação', 15], ['Certificar decurso do prazo', 1]],
    { questions: [['Como será a citação?', ['Meio eletrônico', 'Correio', 'Oficial de justiça', 'Edital']]] }),
  suggested('start', CIVIL_COURTS, 'civel_replica', 'Réplica e especificação de provas',
    'O autor é ouvido em 15 dias sobre preliminares e fatos novos da contestação (CPC, arts. 350 e 351) e responde à reconvenção no mesmo prazo (art. 343, § 1º). Do saneamento, as partes pedem ajustes em 5 dias (art. 357, § 1º).',
    [['Intimar o autor', 2], ['Aguardar réplica', 15], ['Intimar as partes', 5], ['Certificar decurso do prazo', 1], ['Fazer conclusão', 1]]),
  suggested('start', CIVIL_AND_TREASURY, 'civel_monitoria', 'Ação monitória',
    'O réu é citado para pagar em 15 dias, com honorários de 5%, ou opor embargos no mesmo prazo (CPC, arts. 701 e 702). Sem pagamento nem embargos, forma-se o título executivo. O autor responde aos embargos em 15 dias (art. 702, § 5º).',
    [['Expedir mandado de pagamento', 2], ['Aguardar pagamento ou embargos', 15], ['Certificar decurso do prazo', 1], ['Intimar o autor', 15, OPTIONAL], ['Fazer conclusão', 1]]),

  suggested('hearing', CIVIL_COURTS, 'civel_pericia', 'Prova pericial',
    'As partes têm 15 dias para quesitos, assistente e impugnação do perito (CPC, art. 465, § 1º). O perito apresenta a proposta em 5 dias, e as partes falam sobre ela em 5 (§§ 2º e 3º). O laudo é entregue 20 dias antes da audiência, e as partes se manifestam em 15 (art. 477).',
    [['Intimar as partes', 2], ['Intimar perito', 2, TOGETHER], ['Aguardar quesitos e proposta de honorários', 15], ['Intimar as partes', 5], ['Intimar as partes', 5], ['Aguardar laudo', 30], ['Intimar as partes', 15], ['Intimar perito', 15, OPTIONAL], ['Fazer conclusão', 1]]),
  suggested('hearing', CIVIL_COURTS, 'civel_instrucao', 'Audiência de instrução e julgamento',
    'O rol de testemunhas sai em até 15 dias, com no máximo 10 nomes, 3 por fato (CPC, art. 357, §§ 4º e 6º). Quem intima a testemunha é o advogado; o juízo só o faz nos casos do art. 455, § 4º, como servidor público, militar ou rol do Ministério Público e da Defensoria.',
    [['Agendar ato', 2], ['Intimar as partes', 2], ['Aguardar rol de testemunhas', 15], ['Intimar testemunhas', 5, OPTIONAL], ['Intimar perito', 2, OPTIONAL], ['Conferir intimações', 3], ['Juntar termo de audiência', 1], ['Aguardar razões finais escritas', 30, OPTIONAL], ['Fazer conclusão', 1]]),

  suggested('decision', CIVIL_COURTS, 'civel_apelacao', 'Apelação cível',
    'Recurso e contrarrazões têm 15 dias cada (CPC, arts. 1.003, § 5º, e 1.010, § 1º). O juiz não examina a admissibilidade: os autos sobem direto ao tribunal (art. 1.010, § 3º). Só há retratação, em 5 dias, na extinção sem mérito, no indeferimento da inicial e na improcedência liminar (arts. 331, 332 e 485, § 7º).',
    [['Certificar tempestividade e preparo', 2], ['Fazer conclusão', 5, OPTIONAL], ['Intimar apelado', 2], ['Aguardar contrarrazões', 15], ['Intimar apelante do recurso adesivo', 15, OPTIONAL], ['Enviar autos ao tribunal', 5]]),
  suggested('decision', CIVIL_COURTS, 'civel_transito', 'Trânsito em julgado e arquivamento',
    'O recurso é de 15 dias, e os embargos de declaração, de 5 (CPC, arts. 1.003, § 5º, e 1.023). Sentença contra ente público pode depender de remessa ao tribunal, mesmo sem recurso (art. 496).',
    [['Intimar da sentença', 2], ['Aguardar prazo de recurso', 15], ['Enviar autos ao tribunal', 5, OPTIONAL], ['Certificar trânsito em julgado', 1], ['Calcular custas finais', 5, OPTIONAL], ['Arquivar', 5]]),
  suggested('decision', CIVIL_COURTS, 'civel_abandono', 'Intimação por abandono da causa',
    'Parado o processo por mais de 1 ano por negligência das partes, ou por mais de 30 dias por falta de ato do autor, a parte é intimada pessoalmente para agir em 5 dias (CPC, art. 485, II, III e § 1º). Depois da contestação, a extinção por abandono do autor depende de pedido do réu (§ 6º).',
    [['Certificar paralisação', 2], ['Expedir carta de intimação pessoal', 2], ['Aguardar retorno', 10], ['Aguardar manifestação', 5], ['Intimar o réu', 5, OPTIONAL], ['Certificar decurso do prazo', 1], ['Fazer conclusão', 1]]),

  suggested('enforcement', CIVIL_COURTS, 'civel_cumprimento', 'Cumprimento de sentença por quantia',
    'O executado paga em 15 dias; depois, incidem multa e honorários de 10% cada, e sai o mandado de penhora (CPC, art. 523). A impugnação corre nos 15 dias seguintes, sem nova intimação (art. 525). Pedido feito mais de 1 ano depois do trânsito exige intimação pessoal por carta (art. 513, § 4º).',
    [['Conferir demonstrativo do crédito', 2], ['Intimar executado', 2], ['Aguardar pagamento voluntário', 15], ['Certificar decurso do prazo', 1], ['Expedir mandado de penhora e avaliação', 2, OPTIONAL], ['Aguardar impugnação', 15], ['Intimar exequente', 15, OPTIONAL], ['Fazer conclusão', 1]]),
  suggested('enforcement', CIVIL, 'civel_execucao', 'Execução de título extrajudicial',
    'O executado é citado para pagar em 3 dias, e o mandado já traz a ordem de penhora e avaliação (CPC, art. 829). Os embargos são de 15 dias e não dependem de penhora (arts. 914 e 915). No mesmo prazo, ele pode depositar 30% e parcelar o resto em até 6 vezes (art. 916). Não encontrado, os bens são arrestados (art. 830).',
    [['Expedir mandado de citação, penhora e avaliação', 2], ['Expedir certidão para averbação', 3, OPTIONAL_TOGETHER], ['Aguardar cumprimento pelo oficial de justiça', 20], ['Juntar e certificar', 1], ['Aguardar embargos ou parcelamento', 15], ['Intimar exequente', 5], ['Fazer conclusão', 1]]),
  suggested('enforcement', CIVIL_COURTS, 'civel_bloqueio', 'Bloqueio de dinheiro em conta',
    'A ordem é feita sem aviso prévio ao executado, e o excesso é liberado em 24 horas da resposta (CPC, art. 854, caput e § 1º). Intimado, ele tem 5 dias para apontar impenhorabilidade ou excesso (§ 3º). Sem manifestação, o bloqueio vira penhora, e o valor vai para a conta do juízo em 24 horas (§ 5º). Só intime depois da resposta do banco.',
    [['Registrar ordem de bloqueio', 1], ['Conferir resposta dos bancos', 2], ['Cancelar bloqueio em excesso', 1, OPTIONAL], ['Intimar executado', 2], ['Aguardar manifestação', 5], ['Fazer conclusão', 1], ['Transferir valor para conta do juízo', 1, OPTIONAL], ['Expedir alvará de levantamento', 2, OPTIONAL]]),
  suggested('enforcement', CIVIL_COURTS, 'civel_penhora', 'Intimação da penhora e avaliação',
    'O executado é intimado de imediato, na pessoa do advogado (CPC, art. 841); no imóvel, também o cônjuge, salvo na separação absoluta (art. 842). A substituição do bem é pedida em 10 dias (art. 847), e a penhora incorreta, apontada em 15 (arts. 525, § 11, e 917, § 1º).',
    [['Juntar e certificar', 1], ['Intimar executado', 2], ['Intimar cônjuge', 5, OPTIONAL_TOGETHER], ['Intimar coproprietário ou credor com garantia', 5, OPTIONAL_TOGETHER], ['Aguardar manifestação', 15], ['Intimar exequente', 5], ['Fazer conclusão', 1]]),
  suggested('enforcement', CIVIL_AND_FAMILY, 'civel_leilao', 'Leilão judicial',
    'Edital publicado e interessados do art. 889 avisados com pelo menos 5 dias de antecedência (CPC, arts. 887, § 1º, e 889). Sem preço mínimo fixado, é vil o lance abaixo de 50% da avaliação (art. 891). A carta de arrematação sai depois de 10 dias sem impugnação (art. 903, §§ 2º e 3º).',
    [['Intimar leiloeiro', 2], ['Conferir edital', 3], ['Publicar edital', 2], ['Intimar executado e interessados', 5, TOGETHER], ['Juntar e certificar', 2], ['Aguardar impugnação', 10], ['Expedir carta de arrematação ou ordem de entrega', 5], ['Expedir mandado de imissão na posse', 2, OPTIONAL], ['Expedir alvará de levantamento', 5, OPTIONAL]]),
  suggested('enforcement', CIVIL_AND_FAMILY, 'civel_sem_bens', 'Suspensão da execução sem devedor ou bens',
    'A execução e a prescrição ficam suspensas por 1 ano; depois, os autos são arquivados e voltam se aparecerem bens (CPC, art. 921, §§ 1º a 3º). A prescrição conta da ciência da primeira tentativa frustrada (§ 4º). Antes de reconhecê-la, o juiz ouve as partes em 15 dias (§ 5º). Vale também para o cumprimento de sentença (§ 7º).',
    [['Certificar diligências', 2], ['Intimar exequente', 5], ['Fazer conclusão', 1], ['Intimar da decisão', 2], ['Incluir na lista de controle', 2]]),

  suggested('incident', CIVIL_AND_FAMILY, 'civel_embargos', 'Embargos à execução',
    'São distribuídos por dependência e autuados em apartado (CPC, art. 914, § 1º). Em regra, não suspendem a execução (art. 919). O exequente é ouvido em 15 dias (art. 920, I).',
    [['Certificar tempestividade', 2], ['Apensar ao processo principal', 2], ['Fazer conclusão', 1], ['Intimar embargado', 2], ['Aguardar impugnação', 15], ['Fazer conclusão', 1]]),
  suggested('incident', ALL_CIVIL, 'civel_carta_expedida', 'Carta precatória cível expedida',
    'O juiz fixa o prazo de cumprimento, e as partes são intimadas da expedição (CPC, art. 261). A carta é de preferência eletrônica (art. 263). O prazo da parte corre da juntada do comunicado do juízo deprecado (arts. 231, VI, e 232).',
    [['Expedir carta precatória', 5], ['Enviar carta precatória', 1], ['Intimar as partes', 2, TOGETHER], ['Aguardar cumprimento pelo juízo deprecado', 40], ['Juntar carta precatória devolvida', 1]]),
  suggested('incident', ALL_CIVIL, 'civel_carta_recebida', 'Carta precatória cível recebida',
    'A citação ou intimação feita é informada de imediato ao juízo deprecante (CPC, art. 232). Cumprida, a carta é devolvida em 10 dias, pagas as custas (art. 268). A recusa é motivada (art. 267).',
    [['Conferir requisitos da carta', 2], ['Expedir mandado de citação', 5, OPTIONAL], ['Expedir mandado de intimação', 5, OPTIONAL], ['Aguardar cumprimento pelo oficial de justiça', 20], ['Comunicar juízo deprecante', 1], ['Devolver carta precatória', 5]]),
];

/** Família e Sucessões: dias úteis (CPC, art. 219). O processo corre em segredo de justiça (art. 189, II). */
const family = [
  suggested('urgent', FAMILY, 'familia_prisao', 'Alimentos sob pena de prisão',
    'O executado é intimado pessoalmente para, em 3 dias, pagar, provar que pagou ou justificar (CPC, art. 528). Sem isso, a decisão é protestada, e a prisão é de 1 a 3 meses, em regime fechado, separado dos presos comuns (§§ 1º, 3º e 4º). Só autorizam a prisão as 3 parcelas anteriores ao pedido e as que vencerem depois (§ 7º). Pago o débito, a ordem é suspensa (§ 6º). No título extrajudicial, o executado é citado (art. 911).',
    [['Conferir demonstrativo do crédito', 2], ['Expedir mandado de intimação', 2], ['Aguardar cumprimento pelo oficial de justiça', 10], ['Aguardar pagamento ou justificativa', 3], ['Certificar decurso do prazo', 1], ['Intimar exequente', 5, OPTIONAL], ['Abrir vista ao Ministério Público', 5, OPTIONAL], ['Fazer conclusão', 1],
      ['Expedir ofício para protesto', 2, OPTIONAL], ['Expedir mandado de prisão civil', 1, OPTIONAL], ['Incluir na lista de controle', 1, OPTIONAL]]),
  suggested('urgent', FAMILY, 'familia_desconto', 'Desconto de alimentos em folha',
    'O ofício traz nome e CPF do exequente e do executado, o valor mensal, a duração e a conta do depósito. O desconto começa na primeira remuneração depois do protocolo, sob pena de crime de desobediência (CPC, art. 529, §§ 1º e 2º).',
    [['Conferir dados do ofício', 1], ['Expedir ofício ao empregador', 1], ['Juntar comprovante de entrega', 5], ['Aguardar retorno do empregador', 20], ['Juntar e certificar', 1]]),

  suggested('start', FAMILY, 'familia_citacao', 'Citação e audiência de mediação em ação de família',
    'O réu é citado pessoalmente, pelo menos 15 dias antes da audiência, e o mandado vai sem cópia da petição inicial (CPC, art. 695). Na guarda, o juiz pergunta antes se há risco de violência doméstica e dá 5 dias para a prova (art. 699-A). Sem acordo, a contestação é de 15 dias (arts. 335 e 697). O Ministério Público só atua se houver incapaz ou vítima de violência doméstica (art. 698).',
    [['Agendar ato', 2], ['Expedir mandado de citação', 2], ['Intimar o autor', 2, TOGETHER], ['Abrir vista ao Ministério Público', 2, OPTIONAL_TOGETHER], ['Aguardar indícios de violência doméstica', 5, OPTIONAL], ['Conferir intimações', 3], ['Juntar termo de audiência', 1], ['Aguardar contestação', 15], ['Certificar decurso do prazo', 1]]),
  suggested('start', FAMILY, 'familia_alimentos', 'Ação de alimentos',
    'A citação é enviada em 48 horas, com o dia da audiência, e o empregador é oficiado para informar os ganhos até essa data (Lei 5.478/1968, art. 5º, caput e § 7º). As partes levam até 3 testemunhas (art. 8º). A falta do autor arquiva o pedido; a do réu traz revelia (art. 7º).',
    [['Agendar ato', 1], ['Expedir carta de citação', 1], ['Expedir ofício ao empregador', 2, TOGETHER], ['Intimar o autor', 2, TOGETHER], ['Abrir vista ao Ministério Público', 2, TOGETHER], ['Conferir intimações', 3], ['Expedir mandado de citação', 2, OPTIONAL], ['Juntar termo de audiência', 1], ['Fazer conclusão', 1]]),
  suggested('start', FAMILY, 'familia_consensual', 'Divórcio ou fim de união estável por acordo',
    'O pedido é assinado pelos dois e trata de bens, pensão, guarda e visitas (CPC, arts. 731 e 732). Havendo incapaz, o Ministério Público é ouvido antes da homologação (art. 698), com prazo próprio de 30 dias (art. 178). A partilha pode ficar para depois.',
    [['Conferir documentos e acordo', 2], ['Aguardar manifestação do Ministério Público', 30, OPTIONAL], ['Fazer conclusão', 1], ['Intimar da sentença', 2], ['Certificar trânsito em julgado', 1], ['Expedir mandado de averbação', 3], ['Expedir formal de partilha', 5, OPTIONAL], ['Arquivar', 5]]),
  suggested('start', FAMILY, 'familia_paternidade', 'Averiguação oficiosa de paternidade',
    'Começa com a certidão enviada pelo registro civil. A mãe é ouvida, e o suposto pai, notificado. Se ele confirma, lavra-se o termo, e a certidão vai ao registro; se nega ou não atende em 30 dias, os autos seguem ao Ministério Público (Lei 8.560/1992, art. 2º, §§ 1º a 4º).',
    [['Agendar ato', 5], ['Expedir mandado de notificação', 5], ['Aguardar comparecimento do suposto pai', 20], ['Lavrar termo de reconhecimento', 1, OPTIONAL], ['Enviar certidão ao registro civil', 2, OPTIONAL], ['Remeter autos ao Ministério Público', 2, OPTIONAL]]),
  suggested('start', FAMILY, 'familia_regime', 'Alteração do regime de bens',
    'O Ministério Público é intimado, e a mudança é divulgada por edital; a decisão só sai depois de 30 dias da publicação (CPC, art. 734, § 1º). Transitada em julgado, há mandado de averbação ao registro civil e ao de imóveis e, se um dos cônjuges for empresário, à junta comercial (§ 3º).',
    [['Publicar edital', 5], ['Abrir vista ao Ministério Público', 2, TOGETHER], ['Aguardar prazo do edital', 30], ['Fazer conclusão', 1], ['Intimar da sentença', 2], ['Certificar trânsito em julgado', 1], ['Expedir mandado de averbação', 3]]),
  suggested('start', FAMILY, 'familia_inventario', 'Inventário: início e primeiras declarações',
    'O inventariante presta compromisso em 5 dias (CPC, art. 617, parágrafo único) e as primeiras declarações em 20 (art. 620). Herdeiros são citados pelo correio, com edital, e a Fazenda é intimada (art. 626); o Ministério Público, só se houver incapaz ou ausente. A vista às partes é de 15 dias (art. 627), e a Fazenda informa o valor dos imóveis nos 15 seguintes (art. 629).',
    [['Intimar inventariante', 2], ['Aguardar compromisso do inventariante', 5], ['Aguardar primeiras declarações', 20], ['Expedir carta de citação', 5], ['Publicar edital', 5, TOGETHER], ['Intimar a Fazenda Pública', 2, TOGETHER], ['Abrir vista ao Ministério Público', 2, OPTIONAL_TOGETHER], ['Conferir intimações', 10], ['Intimar as partes', 15], ['Aguardar informação da Fazenda Pública', 15], ['Incluir na lista de controle', 2]]),

  suggested('hearing', FAMILY, 'familia_curatela', 'Interdição: entrevista e perícia',
    'O interditando é citado para a entrevista com o juiz, no local onde estiver, se não puder ir (CPC, art. 751). Ele impugna o pedido em 15 dias, contados da entrevista; sem advogado, recebe curador especial (art. 752). Só depois vem a perícia (art. 753). O Ministério Público atua como fiscal, com prazo próprio de 30 dias (arts. 178 e 752, § 1º).',
    [['Agendar ato', 2], ['Expedir mandado de citação', 2], ['Abrir vista ao Ministério Público', 2, TOGETHER], ['Juntar termo de entrevista', 1], ['Intimar curador ou defensor', 2, OPTIONAL], ['Aguardar impugnação', 15], ['Intimar perito', 2], ['Aguardar laudo', 30], ['Intimar as partes', 15], ['Aguardar manifestação do Ministério Público', 30], ['Fazer conclusão', 1]]),

  suggested('decision', FAMILY, 'familia_curatela_sentenca', 'Curatela: registro, publicação e compromisso',
    'O curador presta compromisso em 5 dias (CPC, art. 759). A sentença é inscrita no registro civil e publicada no sítio do tribunal e na plataforma do CNJ, por 6 meses, uma vez na imprensa local e 3 vezes no órgão oficial, com intervalo de 10 dias (art. 755, § 3º). O curador presta contas todo ano (Lei 13.146/2015, art. 84, § 4º).',
    [['Intimar curador', 2], ['Aguardar compromisso do curador', 5], ['Expedir mandado ao registro civil', 2], ['Publicar sentença no sítio do tribunal e no CNJ', 2, TOGETHER], ['Publicar edital', 2, TOGETHER], ['Conferir as três publicações', 20], ['Incluir na lista de controle', 2]]),
  suggested('decision', FAMILY, 'familia_partilha', 'Inventário: imposto, partilha e formal',
    'As partes falam em 15 dias sobre o laudo, as últimas declarações e o esboço (CPC, arts. 635, 637 e 652) e em 5 sobre o cálculo do imposto (art. 638). O pedido de quinhão é de 15 dias (art. 647). Pago o imposto e juntada a certidão negativa, sai a sentença (art. 654), e, com o trânsito, o formal (art. 655). O inventário deve terminar em 12 meses (art. 611).',
    [['Aguardar laudo', 30, OPTIONAL], ['Intimar as partes', 15, OPTIONAL], ['Lavrar termo de últimas declarações', 5], ['Intimar as partes', 15], ['Calcular imposto', 5], ['Intimar as partes', 5], ['Intimar a Fazenda Pública', 5], ['Aguardar pedidos de quinhão', 15], ['Preparar esboço da partilha', 10], ['Intimar as partes', 15], ['Conferir imposto e certidões negativas', 5], ['Fazer conclusão', 1], ['Expedir formal de partilha', 5]]),
  suggested('decision', FAMILY, 'familia_arrolamento', 'Partilha amigável ou herdeiro único',
    'Entre partes capazes, a partilha amigável é homologada de plano, e o mesmo vale para a adjudicação ao herdeiro único (CPC, art. 659). Imposto e taxas não se discutem no processo (art. 662). Com o trânsito, saem o formal ou a carta e os alvarás, e o fisco é intimado (art. 659, § 2º).',
    [['Conferir documentos e plano de partilha', 5], ['Fazer conclusão', 1], ['Intimar da sentença', 2], ['Certificar trânsito em julgado', 1], ['Expedir formal de partilha', 5], ['Expedir alvará de levantamento', 2, OPTIONAL], ['Intimar a Fazenda Pública', 2], ['Arquivar', 5]]),
  suggested('incident', FAMILY, 'familia_testamento', 'Abertura e registro de testamento',
    'O testamento cerrado é aberto pelo juiz e lido pelo escrivão, com termo. Ouvido o Ministério Público, é registrado, arquivado e cumprido, e o testamenteiro assina o termo da testamentária (CPC, art. 735). O testamento público segue o mesmo caminho, sem a abertura (art. 736).',
    [['Lavrar termo de abertura', 1, OPTIONAL], ['Abrir vista ao Ministério Público', 2], ['Aguardar manifestação do Ministério Público', 30], ['Fazer conclusão', 1], ['Registrar testamento', 2], ['Intimar testamenteiro', 2], ['Expedir certidão', 5, OPTIONAL]]),
];

/**
 * Fazenda Pública: dias úteis. O ente público e o Ministério Público têm o dobro (CPC, arts. 180 e 183), menos quando a lei dá prazo próprio, como
 * nos 30 dias dos arts. 535 e 910, nos da Lei 6.830/1980 e nos do mandado de segurança. O modelo diz sempre o prazo simples.
 */
const treasury = [
  suggested('urgent', TREASURY, 'fazenda_seguranca', 'Mandado de segurança',
    'A autoridade é notificada para prestar informações em 10 dias, e o órgão de representação judicial tem ciência do processo (Lei 12.016/2009, art. 7º, I e II). A secretaria junta os ofícios com a prova da entrega (art. 11). O Ministério Público opina em 10 dias, improrrogáveis, e a decisão sai em 30 (art. 12). São prazos próprios, sem dobra.',
    [['Notificar autoridade coatora', 1], ['Dar ciência ao órgão de representação judicial', 1, TOGETHER], ['Juntar comprovantes de entrega', 2], ['Aguardar informações da autoridade', 10], ['Certificar decurso do prazo', 1], ['Abrir vista ao Ministério Público', 10], ['Fazer conclusão', 1]]),
  suggested('urgent', TREASURY, 'fazenda_tutela', 'Cumprimento de tutela contra ente público',
    'A decisão vai à autoridade que deve cumprir e ao órgão de advocacia pública, que é intimado por carga, remessa ou meio eletrônico (CPC, arts. 183, § 1º, e 242, § 3º). Ajuste a espera ao prazo fixado pelo juiz.',
    [['Expedir ofício encaminhando decisão', 1], ['Intimar representante judicial', 1, TOGETHER], ['Aguardar cumprimento', 10], ['Juntar e certificar', 1], ['Fazer conclusão', 1]]),

  suggested('start', TREASURY, 'fazenda_citacao', 'Citação do ente público',
    'A citação é feita ao órgão de advocacia pública, nunca pelo correio (CPC, arts. 242, § 3º, e 247, III). A contestação é de 15 dias, contados em dobro (arts. 183 e 335). A audiência de conciliação só ocorre quando se admite acordo (art. 334, § 4º, II).',
    [['Enviar citação ao representante judicial', 2], ['Agendar ato', 2, OPTIONAL_TOGETHER], ['Aguardar contestação do ente público', 15], ['Certificar decurso do prazo', 1], ['Fazer conclusão', 1]]),
  suggested('start', TREASURY, 'fazenda_fiscal_citacao', 'Execução fiscal: citação',
    'O executado paga ou garante a execução em 5 dias. A citação é pelo correio, salvo pedido da Fazenda; se o aviso não volta em 15 dias, segue por oficial ou edital, este com prazo de 30 dias (Lei 6.830/1980, art. 8º). Toda intimação da Fazenda é pessoal, e pode ser por vista dos autos (art. 25).',
    [['Expedir carta de citação', 2, answered(1, 1)], ['Aguardar retorno do aviso de recebimento', 15, answered(1, 1)], ['Expedir mandado de citação', 2, answered(1, 2)], ['Aguardar cumprimento pelo oficial de justiça', 10, answered(1, 2)], ['Publicar edital', 5, answered(1, 3)], ['Aguardar prazo do edital', 30, answered(1, 3)],
      ['Juntar e certificar', 1], ['Aguardar pagamento ou garantia', 5], ['Certificar decurso do prazo', 1], ['Abrir vista à Fazenda Pública', 5]],
    { questions: [['Como será a citação?', ['Correio', 'Oficial de justiça', 'Edital']]] }),

  suggested('decision', TREASURY, 'fazenda_remessa', 'Sentença contra ente público e remessa necessária',
    'O recurso é de 15 dias, em dobro para o ente público (CPC, arts. 183 e 1.003, § 5º). Sem ele, os autos sobem mesmo assim (art. 496, § 1º), salvo condenação certa abaixo de 1.000 salários mínimos para a União, 500 para estados e capitais e 100 para os demais municípios (§ 3º), ou sentença fundada em precedente vinculante (§ 4º).',
    [['Intimar da sentença', 2], ['Aguardar prazo de recurso do ente público', 15], ['Certificar decurso do prazo', 1], ['Conferir se há dispensa da remessa', 2], ['Enviar autos ao tribunal', 5, OPTIONAL], ['Certificar trânsito em julgado', 1, OPTIONAL]]),
  suggested('decision', TREASURY, 'fazenda_seguranca_sentenca', 'Sentença em mandado de segurança',
    'Concedida a ordem, o inteiro teor vai por ofício à autoridade e à pessoa jurídica (Lei 12.016/2009, art. 13), e os autos sobem ao tribunal mesmo sem recurso (art. 14, § 1º). A autoridade também pode recorrer (§ 2º).',
    [['Comunicar sentença à autoridade coatora', 1], ['Comunicar sentença à pessoa jurídica', 1, TOGETHER], ['Intimar da sentença', 2, TOGETHER], ['Aguardar prazo de recurso do ente público', 15], ['Enviar autos ao tribunal', 5]]),

  suggested('enforcement', TREASURY, 'fazenda_cumprimento', 'Cumprimento de sentença contra a Fazenda Pública',
    'O credor apresenta o demonstrativo, sem a multa de 10% (CPC, art. 534), e o ente público, intimado por carga, remessa ou meio eletrônico, impugna em 30 dias (art. 535). No título extrajudicial, é citado para embargos no mesmo prazo (art. 910). São prazos próprios, sem dobra.',
    [['Conferir demonstrativo do crédito', 2], ['Intimar representante judicial', 2], ['Aguardar impugnação à execução', 30], ['Certificar decurso do prazo', 1], ['Intimar exequente', 15, OPTIONAL], ['Fazer conclusão', 1]]),
  suggested('enforcement', TREASURY, 'fazenda_requisicao', 'Precatório ou requisição de pequeno valor',
    'Sem impugnação, sai o precatório, por meio do presidente do tribunal, ou a requisição de pequeno valor, paga em 2 meses da entrega (CPC, art. 535, § 3º). O modelo conta 40 dias úteis, cerca de 2 meses: confira a data no calendário.',
    [['Conferir dados da requisição', 2], ['Enviar requisição à autoridade', 2, answered(1, 1)], ['Enviar precatório ao presidente do tribunal', 2, answered(1, 2)], ['Incluir na lista de controle', 1], ['Aguardar pagamento da requisição', 40, answered(1, 1)], ['Juntar comprovante de pagamento', 2, answered(1, 1)], ['Expedir alvará de levantamento', 2, OPTIONAL]],
    { questions: [['Qual é a requisição?', ['Pequeno valor', 'Precatório']]] }),
  suggested('enforcement', TREASURY, 'fazenda_fiscal_penhora', 'Execução fiscal: penhora e prazo de embargos',
    'O oficial cumpre a diligência em 10 dias (Lei 6.830/1980, art. 37, parágrafo único), e o auto já traz a avaliação (art. 13). A penhora é registrada (art. 14), e o cônjuge, intimado se o bem for imóvel (art. 12, § 2º). Os embargos são de 30 dias, contados do depósito, da garantia ou da intimação da penhora (art. 16).',
    [['Expedir mandado de penhora e avaliação', 2], ['Aguardar cumprimento pelo oficial de justiça', 10], ['Registrar penhora', 5, OPTIONAL], ['Intimar executado', 2], ['Intimar cônjuge', 5, OPTIONAL_TOGETHER], ['Aguardar embargos à execução fiscal', 30], ['Certificar decurso do prazo', 1], ['Abrir vista à Fazenda Pública', 5]]),
  suggested('enforcement', TREASURY, 'fazenda_fiscal_leilao', 'Execução fiscal: leilão',
    'Entre o edital e o leilão correm de 10 a 30 dias, e a Fazenda é intimada pessoalmente com a mesma antecedência (Lei 6.830/1980, art. 22). Havendo lance, ela tem 30 dias para ficar com o bem pela melhor oferta (art. 24, II, b).',
    [['Intimar leiloeiro', 2], ['Conferir edital', 3], ['Publicar edital', 2], ['Intimar a Fazenda Pública', 2, TOGETHER], ['Intimar executado e interessados', 5, TOGETHER], ['Juntar e certificar', 2], ['Aguardar adjudicação pela Fazenda Pública', 30], ['Expedir carta de arrematação ou ordem de entrega', 5]]),
  suggested('enforcement', TREASURY, 'fazenda_fiscal_suspensao', 'Execução fiscal sem devedor ou bens',
    'A execução é suspensa, sem correr a prescrição, com vista à Fazenda. Passado 1 ano, os autos são arquivados e voltam se o devedor ou os bens aparecerem (Lei 6.830/1980, art. 40, §§ 1º a 3º). A prescrição intercorrente só é reconhecida depois de ouvida a Fazenda (§ 4º).',
    [['Certificar diligências', 2], ['Fazer conclusão', 1], ['Abrir vista à Fazenda Pública', 5], ['Incluir na lista de controle', 2]]),

  suggested('incident', TREASURY, 'fazenda_fiscal_embargos', 'Embargos à execução fiscal',
    'Só são admitidos com a execução garantida (Lei 6.830/1980, art. 16, § 1º). A Fazenda impugna em 30 dias, prazo próprio, sem dobra (art. 17). Não há audiência se a prova for só documental, e a sentença sai em 30 dias. Julgados procedentes, os autos sobem ao tribunal (CPC, art. 496, II).',
    [['Certificar tempestividade e garantia', 2], ['Apensar ao processo principal', 2], ['Fazer conclusão', 1], ['Intimar a Fazenda Pública', 2], ['Aguardar impugnação aos embargos', 30], ['Certificar decurso do prazo', 1], ['Fazer conclusão', 1]]),
];

/** Juizado da Fazenda: dias úteis (Lei 9.099/1995, art. 12-A), sem prazo diferenciado para o ente público (Lei 12.153/2009, art. 7º). */
const smallTreasury = [
  suggested('urgent', SMALL_TREASURY, 'jefaz_liminar', 'Providência cautelar ou antecipada',
    'O juiz pode decidir de ofício ou a pedido, em qualquer fase (Lei 12.153/2009, art. 3º), e dessa decisão cabe recurso (art. 4º). Ajuste a espera ao prazo fixado na decisão.',
    [['Expedir ofício encaminhando decisão', 1], ['Intimar representante judicial', 1, TOGETHER], ['Aguardar cumprimento', 10], ['Juntar e certificar', 1], ['Fazer conclusão', 1]]),
  suggested('start', SMALL_TREASURY, 'jefaz_citacao', 'Citação e audiência no Juizado da Fazenda',
    'O ente público é citado pelo menos 30 dias antes da audiência (Lei 12.153/2009, art. 7º) e entrega até ela os documentos que tiver (art. 9º). O laudo, quando houver, é apresentado até 5 dias antes (art. 10).',
    [['Agendar ato', 1], ['Enviar citação ao representante judicial', 2], ['Intimar o autor', 2, TOGETHER], ['Intimar perito', 2, OPTIONAL_TOGETHER], ['Conferir documentos do ente público', 20], ['Juntar termo de audiência', 1], ['Fazer conclusão', 1]]),
  suggested('decision', SMALL_TREASURY, 'jefaz_recurso', 'Recurso à turma recursal da Fazenda',
    'O recurso é de 10 dias, com resposta em 10 (Lei 9.099/1995, art. 42, pelo art. 27 da Lei 12.153/2009). O ente público não tem prazo em dobro (Lei 12.153/2009, art. 7º), e não há remessa necessária (art. 11).',
    [['Certificar tempestividade e preparo', 2], ['Intimar recorrido', 2], ['Aguardar resposta ao recurso', 10], ['Juntar e certificar', 1], ['Enviar autos à turma recursal', 2]]),
  suggested('enforcement', SMALL_TREASURY, 'jefaz_obrigacao', 'Cumprimento de obrigação de fazer',
    'Transitada em julgado a sentença ou o acordo, a ordem vai por ofício do juiz à autoridade citada para a causa, com cópia da decisão (Lei 12.153/2009, art. 12). A lei não fixa o prazo do cumprimento: use o da decisão.',
    [['Certificar trânsito em julgado', 1], ['Expedir ofício à autoridade', 2], ['Aguardar cumprimento', 30], ['Juntar e certificar', 1], ['Intimar o autor', 5], ['Arquivar', 2, OPTIONAL]]),
  suggested('enforcement', SMALL_TREASURY, 'jefaz_pagamento', 'Requisição de pagamento no Juizado',
    'A requisição de pequeno valor é paga em até 60 dias da entrega (Lei 12.153/2009, art. 13, I); acima do limite, vai por precatório. Desatendida, o juiz determina o sequestro de imediato (§ 1º). Sem lei local, o limite é de 40 salários mínimos para estados e 30 para municípios (§ 3º). O autor saca sem alvará (§ 6º). O modelo conta 40 dias úteis, cerca de 60 corridos: confira a data.',
    [['Certificar trânsito em julgado', 1], ['Atualizar cálculo', 5], ['Enviar requisição à autoridade', 2, answered(1, 1)], ['Enviar precatório ao presidente do tribunal', 2, answered(1, 2)], ['Incluir na lista de controle', 1], ['Aguardar pagamento da requisição', 40, answered(1, 1)], ['Juntar comprovante de pagamento', 2, answered(1, 1)], ['Fazer conclusão', 1, OPTIONAL], ['Arquivar', 2, OPTIONAL]],
    { questions: [['Qual é a requisição?', ['Pequeno valor', 'Precatório']]] }),
];

/** Infância e Juventude: dias corridos, sem dobro para a Fazenda e o Ministério Público, e com prioridade absoluta (ECA, art. 152, §§ 1º e 2º). */
const youth = [
  suggested('urgent', YOUTH, 'infancia_acolhimento', 'Acolhimento institucional ou familiar',
    'A criança só entra na instituição com Guia de Acolhimento expedida pelo juiz (ECA, art. 101, § 3º). Na urgência, a entidade acolhe antes e comunica em 24 horas (art. 93). O plano individual é feito logo em seguida (art. 101, § 4º), e a situação é reavaliada no máximo a cada 3 meses (art. 19, § 1º).',
    [['Expedir Guia de Acolhimento', 1], ['Abrir vista ao Ministério Público', 1, TOGETHER], ['Atualizar cadastro de acolhimento', 1, TOGETHER], ['Incluir na lista de controle', 1], ['Aguardar plano individual de atendimento', 10], ['Fazer conclusão', 1]]),
  suggested('urgent', YOUTH, 'infancia_internacao', 'Internação provisória',
    'Dura no máximo 45 dias, prazo em que todo o procedimento precisa terminar (ECA, arts. 108 e 183). Não pode ser cumprida em prisão; à espera de vaga, o adolescente fica no máximo 5 dias em repartição policial, em seção separada (art. 185, § 2º).',
    [['Expedir guia de internação provisória', 1], ['Comunicar pais ou responsável', 1, TOGETHER], ['Incluir na lista de controle', 1, TOGETHER], ['Conferir transferência para a unidade', 3], ['Conferir prazo de 45 dias', 25]]),

  suggested('start', YOUTH, 'infancia_representacao', 'Representação e audiência de apresentação',
    'Adolescente e pais têm ciência da representação e são notificados a comparecer com advogado; o internado é requisitado (ECA, art. 184, §§ 1º e 4º). A defesa prévia é de 3 dias, contados da audiência (art. 186, § 3º). Não localizado, há mandado de busca e apreensão, e o processo aguarda (art. 184, § 3º); o mandado vale por 6 meses (Lei 12.594/2012, art. 47).',
    [['Agendar ato', 1], ['Notificar adolescente e responsável', 3], ['Requisitar apresentação do adolescente', 1, OPTIONAL_TOGETHER], ['Abrir vista ao Ministério Público', 1, TOGETHER], ['Juntar termo de audiência', 1], ['Aguardar defesa prévia', 3], ['Requisitar estudo do caso', 5, OPTIONAL], ['Agendar ato', 1], ['Conferir intimações', 3], ['Expedir mandado de busca e apreensão', 1, OPTIONAL]]),
  suggested('start', YOUTH, 'infancia_poder_familiar', 'Perda ou suspensão do poder familiar',
    'O requerido responde em 10 dias (ECA, art. 158), e o estudo social é determinado junto com a citação (art. 157, § 1º). O edital tem prazo de 10 dias, em publicação única (art. 158, § 4º). O Ministério Público tem 5 dias, salvo se for o autor (art. 162). O procedimento termina em até 120 dias (art. 163).',
    [['Expedir mandado de citação', 2], ['Requisitar estudo social', 2, TOGETHER], ['Publicar edital', 2, OPTIONAL], ['Aguardar prazo do edital', 10, OPTIONAL], ['Aguardar resposta do requerido', 10], ['Intimar defensor nomeado', 2, OPTIONAL], ['Abrir vista ao Ministério Público', 5], ['Agendar ato', 2], ['Conferir intimações', 3], ['Juntar termo de audiência', 1], ['Expedir mandado de averbação', 3, OPTIONAL]]),
  suggested('start', YOUTH, 'infancia_guarda', 'Guarda ou tutela',
    'O juiz determina o estudo social e decide sobre a guarda provisória, entregue com termo de responsabilidade (ECA, art. 167). Com o relatório e ouvida a criança, o Ministério Público tem 5 dias, e o juiz, outros 5 (art. 168). Quem assume presta compromisso nos autos (art. 32). O maior de 12 anos precisa consentir, em audiência (art. 28, § 2º).',
    [['Requisitar estudo social', 2], ['Expedir mandado de citação', 2, OPTIONAL_TOGETHER], ['Lavrar termo de responsabilidade', 1, OPTIONAL], ['Aguardar relatório social', 30], ['Abrir vista ao Ministério Público', 5], ['Fazer conclusão', 1], ['Lavrar termo de compromisso', 2]]),
  suggested('start', YOUTH, 'infancia_habilitacao', 'Habilitação para adoção',
    'Em 48 horas, os autos vão ao Ministério Público, que tem 5 dias (ECA, art. 197-B). O programa de preparação e o estudo psicossocial são obrigatórios (art. 197-C). Deferida, a inscrição nos cadastros é feita em 48 horas (art. 50, § 8º), e a habilitação é renovada a cada 3 anos (art. 197-E, § 2º).',
    [['Conferir documentos', 1], ['Abrir vista ao Ministério Público', 5], ['Incluir no programa de preparação', 5], ['Requisitar estudo psicossocial', 2, TOGETHER], ['Certificar conclusão do programa', 60], ['Abrir vista ao Ministério Público', 5], ['Fazer conclusão', 1], ['Inscrever no cadastro de adoção', 2]]),
  suggested('start', YOUTH, 'infancia_administrativa', 'Infração administrativa',
    'O requerido se defende em 10 dias, contados da intimação, que pode ser por edital de 30 dias (ECA, art. 195). Sem defesa, o Ministério Público tem 5 dias, e o juiz decide em outros 5 (art. 196). Com defesa, pode haver audiência (art. 197).',
    [['Expedir mandado de intimação', 3], ['Publicar edital', 2, OPTIONAL], ['Aguardar prazo do edital', 30, OPTIONAL], ['Aguardar defesa', 10], ['Certificar decurso do prazo', 1], ['Abrir vista ao Ministério Público', 5], ['Agendar ato', 2, OPTIONAL], ['Fazer conclusão', 1]]),

  suggested('hearing', YOUTH, 'infancia_reavaliacao', 'Reavaliação do acolhimento',
    'No máximo a cada 3 meses, com relatório da equipe, o juiz decide entre a volta à família e a colocação em família substituta (ECA, art. 19, § 1º). O acolhimento não passa de 18 meses, salvo necessidade fundamentada (§ 2º). Recomendada a destituição, o Ministério Público tem 15 dias para a ação (art. 101, § 10).',
    [['Requisitar relatório da equipe técnica', 10], ['Abrir vista ao Ministério Público', 5], ['Intimar a defesa', 5, OPTIONAL_TOGETHER], ['Agendar ato', 5, OPTIONAL], ['Fazer conclusão', 1], ['Atualizar cadastro de acolhimento', 1], ['Atualizar lista de controle', 1]]),
  suggested('hearing', YOUTH, 'infancia_adocao', 'Adoção e estágio de convivência',
    'Com a concordância dos pais, a audiência é feita em até 10 dias, e eles podem se arrepender em 10 dias da sentença que extingue o poder familiar (ECA, art. 166, §§ 1º e 5º). O estágio dura até 90 dias, prorrogáveis (art. 46), e a ação termina em até 120, prorrogáveis uma vez (art. 47, § 10). O Ministério Público tem 5 dias (art. 168).',
    [['Conferir documentos', 1], ['Consultar cadastro de adoção', 1, TOGETHER], ['Agendar ato', 5, OPTIONAL], ['Lavrar termo de responsabilidade', 1], ['Incluir na lista de controle', 1], ['Aguardar estágio de convivência', 90], ['Juntar relatório da equipe técnica', 5], ['Abrir vista ao Ministério Público', 5], ['Fazer conclusão', 1]]),

  suggested('decision', YOUTH, 'infancia_remissao', 'Remissão ou arquivamento',
    'O arquivamento e a remissão concedida pelo Ministério Público dependem de homologação (ECA, art. 181). Se o juiz discorda, os autos vão ao Procurador-Geral de Justiça (§ 2º). A remissão também cabe em qualquer fase, antes da sentença (art. 188).',
    [['Fazer conclusão', 1], ['Intimar da decisão', 3], ['Encaminhar adolescente ao programa', 3, OPTIONAL], ['Remeter autos ao Procurador-Geral de Justiça', 2, OPTIONAL], ['Arquivar', 2, OPTIONAL]]),
  suggested('decision', YOUTH, 'infancia_sentenca', 'Intimação da sentença em ato infracional',
    'Na internação e na semiliberdade, são intimados o adolescente e o defensor, e o adolescente diz se quer recorrer; não encontrado, são intimados os pais (ECA, art. 190). Nas outras medidas, basta o defensor. O recurso é de 10 dias, sem preparo (art. 198, I e II).',
    [['Intimar adolescente e defensor', 2], ['Intimar pais ou responsável', 2, OPTIONAL], ['Abrir vista ao Ministério Público', 1, TOGETHER], ['Aguardar prazo de recurso', 10], ['Certificar trânsito em julgado', 1]]),
  suggested('decision', YOUTH, 'infancia_recurso', 'Recurso na Infância e Juventude',
    'O prazo é de 10 dias para o Ministério Público e para a defesa, salvo nos embargos de declaração (ECA, art. 198, II). Antes da remessa, o juiz mantém ou reforma a decisão em 5 dias (VII); mantida, os autos sobem em 24 horas (VIII). Na adoção e na perda do poder familiar, a prioridade é absoluta (art. 199-C).',
    [['Certificar tempestividade', 1], ['Intimar recorrido', 1], ['Aguardar resposta ao recurso', 10], ['Fazer conclusão', 5], ['Enviar autos ao tribunal', 1]]),
  suggested('decision', YOUTH, 'infancia_adocao_sentenca', 'Sentença de adoção e registro',
    'A adoção produz efeito desde logo, mas o vínculo se inscreve no registro civil por mandado, que cancela o registro original e do qual não se dá certidão (ECA, arts. 47 e 199-A). A apelação é de 10 dias (art. 198, II). O processo fica guardado para consulta a qualquer tempo (art. 47, § 8º).',
    [['Intimar da sentença', 2], ['Aguardar prazo de recurso', 10], ['Certificar trânsito em julgado', 1], ['Expedir mandado ao registro civil', 2], ['Atualizar cadastro de adoção', 1], ['Atualizar lista de controle', 1], ['Arquivar', 2]]),

  suggested('enforcement', YOUTH, 'infancia_execucao', 'Execução de medida socioeducativa',
    'Cada adolescente tem um processo de execução, com cópia da representação, dos antecedentes, da sentença e dos estudos (Lei 12.594/2012, art. 39), enviado de imediato ao órgão gestor (art. 40). O plano individual sai em até 45 dias na internação e na semiliberdade, e em 15 no meio aberto (arts. 55 e 56). Defesa e Ministério Público falam em 3 dias cada (art. 41).',
    [['Autuar execução da medida', 1], ['Enviar peças ao órgão gestor', 1], ['Aguardar plano individual de atendimento', 45, answered(1, 1)], ['Aguardar plano individual de atendimento', 15, answered(1, 2)], ['Intimar a defesa', 3], ['Abrir vista ao Ministério Público', 3], ['Fazer conclusão', 1], ['Incluir na lista de controle', 1]],
    { questions: [['Qual é a medida?', ['Internação ou semiliberdade', 'Liberdade assistida ou serviços à comunidade']]] }),
  suggested('enforcement', YOUTH, 'infancia_medida_reavaliacao', 'Reavaliação de medida socioeducativa',
    'É feita no máximo a cada 6 meses, com audiência, se necessária, em até 10 dias (Lei 12.594/2012, art. 42). A internação não passa de 3 anos, e a liberação é obrigatória aos 21 (ECA, art. 121, §§ 3º e 5º). A decisão que muda a medida vai ao programa de atendimento (Lei 12.594/2012, art. 44).',
    [['Requisitar relatório da equipe técnica', 10], ['Intimar a defesa', 3], ['Abrir vista ao Ministério Público', 3], ['Agendar ato', 10, OPTIONAL], ['Fazer conclusão', 1], ['Comunicar decisão ao programa de atendimento', 1], ['Atualizar lista de controle', 1]]),
];

export const LAW_TEMPLATE_SUGGESTIONS = Object.freeze([...penal, ...smallCrimes, ...sentence, ...smallClaims, ...civil, ...family, ...treasury, ...smallTreasury, ...youth]);
export const lawTemplateSuggestions = (active) => LAW_TEMPLATE_SUGGESTIONS.filter((item) => item.competences.some((code) => active.includes(code)));
