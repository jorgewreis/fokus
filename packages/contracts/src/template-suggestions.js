/**
 * Modelos de expedição sugeridos por competência (Jorge, 29 e 30/12/2026). Os prazos citados nas notas foram lidos no texto do Planalto em 30/12/2026:
 * CPP, CPC, Lei 7.210/1984 (LEP) e Lei 9.099/1995. O prazo de cada tarefa interna é proposta, e a unidade o ajusta antes de publicar.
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
  suggested('enforcement', SMALL_CLAIMS, 'jec_acordo', 'Homologação e acompanhamento de acordo',
    'O acordo homologado vale como título executivo (Lei 9.099/1995, art. 22, § 1º), e não cabe recurso da sentença que o homologa (art. 41). Ajuste a espera à última parcela.',
    [['Fazer conclusão', 2], ['Intimar da sentença', 5], ['Incluir na lista de controle', 2], ['Aguardar cumprimento', 60], ['Certificar cumprimento', 5], ['Arquivar', 2]]),
  suggested('enforcement', SMALL_CLAIMS, 'jec_penhora', 'Cumprimento de sentença e penhora',
    'A execução da sentença começa a pedido, sem nova citação, e o cálculo é feito por servidor (Lei 9.099/1995, art. 52, II e IV). Na execução de título extrajudicial, a penhora é seguida de audiência de conciliação (art. 53, § 1º).',
    [['Atualizar cálculo', 5], ['Pesquisar bens', 5], ['Expedir mandado de penhora e avaliação', 5], ['Aguardar cumprimento pelo oficial de justiça', 20], ['Intimar da penhora', 3], ['Juntar e certificar', 2]]),
  suggested('enforcement', SMALL_CLAIMS, 'jec_sem_bens', 'Extinção por falta de devedor ou de bens',
    'Sem o devedor ou sem bens penhoráveis, o processo é extinto de imediato, com devolução dos documentos ao autor (Lei 9.099/1995, art. 53, § 4º). A certidão de crédito é prática das unidades, não exigência da lei.',
    [['Certificar diligências', 2], ['Fazer conclusão', 2], ['Intimar da sentença', 5], ['Devolver documentos ao autor', 5], ['Expedir certidão de crédito', 5, OPTIONAL], ['Arquivar', 2]]),
];

/** Prazos em dias úteis (CPC, art. 219). A Defensoria tem o dobro (art. 186), contado no prazo marcado como da defesa. O da Fazenda e o do Ministério Público (arts. 180 e 183) ainda não são dobrados sozinhos. */
const civil = [
  suggested('urgent', CIVIL, 'civel_tutela', 'Cumprimento de tutela de urgência',
    'O autor fornece os meios para a citação em 5 dias (CPC, art. 302, II). Na tutela antecipada antecedente, ele adita a inicial em 15 dias (art. 303, § 1º, I); na cautelar antecedente, o réu contesta em 5 dias, e o pedido principal vem em 30 dias da efetivação (arts. 306 e 308).',
    [['Expedir mandado de cumprimento', 1], ['Expedir ofício encaminhando decisão', 1, OPTIONAL_TOGETHER], ['Aguardar cumprimento pelo oficial de justiça', 5], ['Juntar e certificar', 1], ['Aguardar aditamento da inicial', 15, answered(1, 2)], ['Aguardar pedido principal', 30, answered(1, 3)], ['Fazer conclusão', 1]],
    { questions: [['Como a tutela foi pedida?', ['Dentro do processo', 'Antecipada antecedente', 'Cautelar antecedente']]] }),
  suggested('urgent', CIVIL, 'civel_possessoria', 'Liminar de manutenção ou reintegração de posse',
    'Concedida ou não a liminar, o autor promove a citação em 5 dias, e o réu contesta em 15 (CPC, art. 564). Contra ente público, o representante judicial é ouvido antes (art. 562, parágrafo único). No litígio coletivo de mais de ano e dia, há audiência de mediação em até 30 dias, com intimação do Ministério Público (art. 565).',
    [['Expedir mandado de manutenção ou reintegração', 2], ['Aguardar cumprimento pelo oficial de justiça', 10], ['Expedir mandado de citação', 5], ['Intimar Ministério Público e Defensoria', 2, OPTIONAL], ['Aguardar contestação', 15], ['Certificar decurso do prazo', 1]]),

  suggested('start', CIVIL, 'civel_emenda', 'Emenda da petição inicial',
    'O autor emenda ou completa a inicial em 15 dias, sob pena de indeferimento (CPC, art. 321). Sem o pagamento das custas em 15 dias, a distribuição é cancelada (art. 290).',
    [['Intimar o autor', 2], ['Aguardar emenda', 15], ['Certificar decurso do prazo', 1], ['Fazer conclusão', 1]]),
  suggested('start', CIVIL, 'civel_citacao', 'Citação e audiência de conciliação',
    'A audiência é marcada com 30 dias de antecedência, e o réu é citado com 20 (CPC, art. 334). A citação é de preferência eletrônica, feita em 2 dias úteis; sem confirmação em 3, segue por correio, oficial ou edital (art. 246). O edital tem prazo de 20 a 60 dias (art. 257, III). A contestação é de 15 dias (art. 335).',
    [['Agendar ato', 2], ['Intimar o autor', 2, TOGETHER], ['Enviar citação eletrônica', 2, answered(1, 1)], ['Aguardar confirmação da citação eletrônica', 3, answered(1, 1)], ['Expedir carta de citação', 2, answered(1, 2)], ['Expedir mandado de citação', 2, answered(1, 3)], ['Publicar edital', 5, answered(1, 4)],
      ['Aguardar prazo do edital', 20, answered(1, 4)], ['Juntar e certificar', 1], ['Aguardar contestação', 15], ['Certificar decurso do prazo', 1]],
    { questions: [['Como será a citação?', ['Meio eletrônico', 'Correio', 'Oficial de justiça', 'Edital']]] }),
  suggested('start', CIVIL, 'civel_replica', 'Réplica e especificação de provas',
    'O autor é ouvido em 15 dias sobre preliminares e fatos novos da contestação (CPC, arts. 350 e 351) e responde à reconvenção no mesmo prazo (art. 343, § 1º). Do saneamento, as partes pedem ajustes em 5 dias (art. 357, § 1º).',
    [['Intimar o autor', 2], ['Aguardar réplica', 15], ['Intimar as partes', 5], ['Certificar decurso do prazo', 1], ['Fazer conclusão', 1]]),
  suggested('start', CIVIL, 'civel_monitoria', 'Ação monitória',
    'O réu é citado para pagar em 15 dias, com honorários de 5%, ou opor embargos no mesmo prazo (CPC, arts. 701 e 702). Sem pagamento nem embargos, forma-se o título executivo. O autor responde aos embargos em 15 dias (art. 702, § 5º).',
    [['Expedir mandado de pagamento', 2], ['Aguardar pagamento ou embargos', 15], ['Certificar decurso do prazo', 1], ['Intimar o autor', 15, OPTIONAL], ['Fazer conclusão', 1]]),

  suggested('hearing', CIVIL, 'civel_pericia', 'Prova pericial',
    'As partes têm 15 dias para quesitos, assistente e impugnação do perito (CPC, art. 465, § 1º). O perito apresenta a proposta em 5 dias, e as partes falam sobre ela em 5 (§§ 2º e 3º). O laudo é entregue 20 dias antes da audiência, e as partes se manifestam em 15 (art. 477).',
    [['Intimar as partes', 2], ['Intimar perito', 2, TOGETHER], ['Aguardar quesitos e proposta de honorários', 15], ['Intimar as partes', 5], ['Intimar as partes', 5], ['Aguardar laudo', 30], ['Intimar as partes', 15], ['Intimar perito', 15, OPTIONAL], ['Fazer conclusão', 1]]),
  suggested('hearing', CIVIL, 'civel_instrucao', 'Audiência de instrução e julgamento',
    'O rol de testemunhas sai em até 15 dias, com no máximo 10 nomes, 3 por fato (CPC, art. 357, §§ 4º e 6º). Quem intima a testemunha é o advogado; o juízo só o faz nos casos do art. 455, § 4º, como servidor público, militar ou rol do Ministério Público e da Defensoria.',
    [['Agendar ato', 2], ['Intimar as partes', 2], ['Aguardar rol de testemunhas', 15], ['Intimar testemunhas', 5, OPTIONAL], ['Intimar perito', 2, OPTIONAL], ['Conferir intimações', 3], ['Juntar termo de audiência', 1], ['Aguardar razões finais escritas', 30, OPTIONAL], ['Fazer conclusão', 1]]),

  suggested('decision', CIVIL, 'civel_apelacao', 'Apelação cível',
    'Recurso e contrarrazões têm 15 dias cada (CPC, arts. 1.003, § 5º, e 1.010, § 1º). O juiz não examina a admissibilidade: os autos sobem direto ao tribunal (art. 1.010, § 3º). Só há retratação, em 5 dias, na extinção sem mérito, no indeferimento da inicial e na improcedência liminar (arts. 331, 332 e 485, § 7º).',
    [['Certificar tempestividade e preparo', 2], ['Fazer conclusão', 5, OPTIONAL], ['Intimar apelado', 2], ['Aguardar contrarrazões', 15], ['Intimar apelante do recurso adesivo', 15, OPTIONAL], ['Enviar autos ao tribunal', 5]]),
  suggested('decision', CIVIL, 'civel_transito', 'Trânsito em julgado e arquivamento',
    'O recurso é de 15 dias, e os embargos de declaração, de 5 (CPC, arts. 1.003, § 5º, e 1.023). Sentença contra ente público pode depender de remessa ao tribunal, mesmo sem recurso (art. 496).',
    [['Intimar da sentença', 2], ['Aguardar prazo de recurso', 15], ['Enviar autos ao tribunal', 5, OPTIONAL], ['Certificar trânsito em julgado', 1], ['Calcular custas finais', 5, OPTIONAL], ['Arquivar', 5]]),
  suggested('decision', CIVIL, 'civel_abandono', 'Intimação por abandono da causa',
    'Parado o processo por mais de 1 ano por negligência das partes, ou por mais de 30 dias por falta de ato do autor, a parte é intimada pessoalmente para agir em 5 dias (CPC, art. 485, II, III e § 1º). Depois da contestação, a extinção por abandono do autor depende de pedido do réu (§ 6º).',
    [['Certificar paralisação', 2], ['Expedir carta de intimação pessoal', 2], ['Aguardar retorno', 10], ['Aguardar manifestação', 5], ['Intimar o réu', 5, OPTIONAL], ['Certificar decurso do prazo', 1], ['Fazer conclusão', 1]]),

  suggested('enforcement', CIVIL, 'civel_cumprimento', 'Cumprimento de sentença por quantia',
    'O executado paga em 15 dias; depois, incidem multa e honorários de 10% cada, e sai o mandado de penhora (CPC, art. 523). A impugnação corre nos 15 dias seguintes, sem nova intimação (art. 525). Pedido feito mais de 1 ano depois do trânsito exige intimação pessoal por carta (art. 513, § 4º).',
    [['Conferir demonstrativo do crédito', 2], ['Intimar executado', 2], ['Aguardar pagamento voluntário', 15], ['Certificar decurso do prazo', 1], ['Expedir mandado de penhora e avaliação', 2, OPTIONAL], ['Aguardar impugnação', 15], ['Intimar exequente', 15, OPTIONAL], ['Fazer conclusão', 1]]),
  suggested('enforcement', CIVIL, 'civel_execucao', 'Execução de título extrajudicial',
    'O executado é citado para pagar em 3 dias, e o mandado já traz a ordem de penhora e avaliação (CPC, art. 829). Os embargos são de 15 dias e não dependem de penhora (arts. 914 e 915). No mesmo prazo, ele pode depositar 30% e parcelar o resto em até 6 vezes (art. 916). Não encontrado, os bens são arrestados (art. 830).',
    [['Expedir mandado de citação, penhora e avaliação', 2], ['Expedir certidão para averbação', 3, OPTIONAL_TOGETHER], ['Aguardar cumprimento pelo oficial de justiça', 20], ['Juntar e certificar', 1], ['Aguardar embargos ou parcelamento', 15], ['Intimar exequente', 5], ['Fazer conclusão', 1]]),
  suggested('enforcement', CIVIL, 'civel_bloqueio', 'Bloqueio de dinheiro em conta',
    'A ordem é feita sem aviso prévio ao executado, e o excesso é liberado em 24 horas da resposta (CPC, art. 854, caput e § 1º). Intimado, ele tem 5 dias para apontar impenhorabilidade ou excesso (§ 3º). Sem manifestação, o bloqueio vira penhora, e o valor vai para a conta do juízo em 24 horas (§ 5º). Só intime depois da resposta do banco.',
    [['Registrar ordem de bloqueio', 1], ['Conferir resposta dos bancos', 2], ['Cancelar bloqueio em excesso', 1, OPTIONAL], ['Intimar executado', 2], ['Aguardar manifestação', 5], ['Fazer conclusão', 1], ['Transferir valor para conta do juízo', 1, OPTIONAL], ['Expedir alvará de levantamento', 2, OPTIONAL]]),
  suggested('enforcement', CIVIL, 'civel_penhora', 'Intimação da penhora e avaliação',
    'O executado é intimado de imediato, na pessoa do advogado (CPC, art. 841); no imóvel, também o cônjuge, salvo na separação absoluta (art. 842). A substituição do bem é pedida em 10 dias (art. 847), e a penhora incorreta, apontada em 15 (arts. 525, § 11, e 917, § 1º).',
    [['Juntar e certificar', 1], ['Intimar executado', 2], ['Intimar cônjuge', 5, OPTIONAL_TOGETHER], ['Intimar coproprietário ou credor com garantia', 5, OPTIONAL_TOGETHER], ['Aguardar manifestação', 15], ['Intimar exequente', 5], ['Fazer conclusão', 1]]),
  suggested('enforcement', CIVIL, 'civel_leilao', 'Leilão judicial',
    'Edital publicado e interessados do art. 889 avisados com pelo menos 5 dias de antecedência (CPC, arts. 887, § 1º, e 889). Sem preço mínimo fixado, é vil o lance abaixo de 50% da avaliação (art. 891). A carta de arrematação sai depois de 10 dias sem impugnação (art. 903, §§ 2º e 3º).',
    [['Intimar leiloeiro', 2], ['Conferir edital', 3], ['Publicar edital', 2], ['Intimar executado e interessados', 5, TOGETHER], ['Juntar e certificar', 2], ['Aguardar impugnação', 10], ['Expedir carta de arrematação ou ordem de entrega', 5], ['Expedir mandado de imissão na posse', 2, OPTIONAL], ['Expedir alvará de levantamento', 5, OPTIONAL]]),
  suggested('enforcement', CIVIL, 'civel_sem_bens', 'Suspensão da execução sem devedor ou bens',
    'A execução e a prescrição ficam suspensas por 1 ano; depois, os autos são arquivados e voltam se aparecerem bens (CPC, art. 921, §§ 1º a 3º). A prescrição conta da ciência da primeira tentativa frustrada (§ 4º). Antes de reconhecê-la, o juiz ouve as partes em 15 dias (§ 5º). Vale também para o cumprimento de sentença (§ 7º).',
    [['Certificar diligências', 2], ['Intimar exequente', 5], ['Fazer conclusão', 1], ['Intimar da decisão', 2], ['Incluir na lista de controle', 2]]),

  suggested('incident', CIVIL, 'civel_embargos', 'Embargos à execução',
    'São distribuídos por dependência e autuados em apartado (CPC, art. 914, § 1º). Em regra, não suspendem a execução (art. 919). O exequente é ouvido em 15 dias (art. 920, I).',
    [['Certificar tempestividade', 2], ['Apensar ao processo principal', 2], ['Fazer conclusão', 1], ['Intimar embargado', 2], ['Aguardar impugnação', 15], ['Fazer conclusão', 1]]),
  suggested('incident', CIVIL, 'civel_carta_expedida', 'Carta precatória cível expedida',
    'O juiz fixa o prazo de cumprimento, e as partes são intimadas da expedição (CPC, art. 261). A carta é de preferência eletrônica (art. 263). O prazo da parte corre da juntada do comunicado do juízo deprecado (arts. 231, VI, e 232).',
    [['Expedir carta precatória', 5], ['Enviar carta precatória', 1], ['Intimar as partes', 2, TOGETHER], ['Aguardar cumprimento pelo juízo deprecado', 40], ['Juntar carta precatória devolvida', 1]]),
  suggested('incident', CIVIL, 'civel_carta_recebida', 'Carta precatória cível recebida',
    'A citação ou intimação feita é informada de imediato ao juízo deprecante (CPC, art. 232). Cumprida, a carta é devolvida em 10 dias, pagas as custas (art. 268). A recusa é motivada (art. 267).',
    [['Conferir requisitos da carta', 2], ['Expedir mandado de citação', 5, OPTIONAL], ['Expedir mandado de intimação', 5, OPTIONAL], ['Aguardar cumprimento pelo oficial de justiça', 20], ['Comunicar juízo deprecante', 1], ['Devolver carta precatória', 5]]),
];

export const LAW_TEMPLATE_SUGGESTIONS = Object.freeze([...penal, ...smallCrimes, ...sentence, ...smallClaims, ...civil]);
export const lawTemplateSuggestions = (active) => LAW_TEMPLATE_SUGGESTIONS.filter((item) => item.competences.some((code) => active.includes(code)));
