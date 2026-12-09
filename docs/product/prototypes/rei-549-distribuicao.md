# REI-549: prévia da distribuição de tarefas

Protótipo isolado em [rei-549-distribuicao.html](rei-549-distribuicao.html), com dados exclusivamente fictícios. Não se conecta à API, não autentica nem autoriza, não salva alterações e não distribui tarefas. A simulação é um instrumento para avaliar a interface, não uma implementação de negócio pronta. As amostras e o limite inicial são exemplos de design, não pesos ou limites aprovados para uso real.

## Direção visual e critérios de comparação

A referência de linguagem é o protótipo M2 aprovado `rei-536-m2.html` (estrutura clara, tipografia em escala contida, linhas discretas, raios de 4 a 6 px e leitura textual), junto da direção mais recente aprovada na conversa: base branca/cinza, violeta moderado e poucos ícones. O M2 não é uma imagem específica aprovada da configuração de distribuição: esta tela, proporções e estados são uma proposta e sua fidelidade à imagem específica permanece pendente até existir referência aplicável e inspeção comparativa. Não confundir inspeção de consistência com aprovação visual.

Critérios observáveis para comparar a referência aprovada com a implementação:

| Critério | O que verificar | Evidência necessária |
| --- | --- | --- |
| Composição e hierarquia | Cabeçalho, navegação e conteúdo principal apresentam ordem e alinhamento coerentes com a referência; título, parâmetros, pessoas e prévia são distinguíveis. | Capturas lado a lado na mesma largura em desktop e celular. |
| Proporções e espaçamento | Sidebar, largura do conteúdo, campos e distâncias entre seções mantêm as proporções relevantes; sem sobreposições ou conteúdo cortado. | Capturas de 1440 × 900 e 390 × 844 e medição das diferenças relevantes. |
| Cor e tipografia | Base branca/cinza, violeta em estados ativos e texto escuro; escala e pesos aproximam a referência sem excesso de ícones. | Comparação visual com a referência; contraste medido para texto e foco. |
| Componentes e estados | Bordas discretas, raios coerentes e indicadores de foco; estados de sugestão, confirmação simulada, cancelamento, ausência de elegíveis e conflito distinguíveis por texto. | Capturas por estado e verificação por teclado. |
| Responsividade | Em 390 px não há rolagem horizontal do documento; seções permanecem legíveis e a explicação de critérios continua disponível. | Inspeção visual e verificação da largura do documento. |
| Conteúdo e limites | Exemplos identificados como fictícios; ações não afirmam salvar, conceder acesso ou atribuir tarefas reais. | Inspeção dos textos e execução dos fluxos simulados. |

## Comparação visual observada

Foram inspecionadas capturas sintéticas em 1440 × 900 e 390 × 844 da prévia e capturas da referência M2 nas mesmas larguras. Em desktop, ambas usam cabeçalho horizontal, barra lateral de navegação e conteúdo alinhado à esquerda, com base branca/cinza, separadores discretos, contornos finos e tipografia sem serifa. As duas apresentam indicador de dados fictícios e hierarquia entre título, descrição e seções. Na largura móvel, a prévia mantém os parâmetros em uma coluna, sem rolagem horizontal do documento, e move a explicação dos critérios para depois dos participantes e da simulação.

As telas possuem objetivos diferentes: a referência mostra o quadro de tarefas com colunas e cartões operacionais; a proposta mostra configuração e uma simulação, com painel lateral explicativo no desktop. Ela usa violeta pontual por orientação visual posterior, enquanto a referência M2 usa acentos azuis. Estas são comparações de linguagem geral, não uma alegação de fidelidade a uma imagem aprovada específica para a distribuição. Valores, proporções e estados desta tela ainda dependem de uma referência própria e de revisão do usuário. A inspeção não inclui medição de contraste nem teste com leitor de tela.
## Critérios funcionais da simulação

- A amostra parte de pessoas fictícias; Daniela e Elisa começam desmarcadas e permitem exercitar o desempate por intervalo e o empate integral; para os valores iniciais Bruno é sugerido porque empata na produção com Carla e tem menos pendências.
- A produção é contada a partir da implantação, com data inicial identificada; tarefas anteriores não recebem pontos estimados. A prévia não representa nem inventa a data real.
- Participantes abaixo do limite são considerados; caso todos os selecionados estejam no limite ou acima, todos passam para comparação. O limite usado no exemplo é editável e não implica regra técnica já integrada.
- A ordem é menor produção ponderada (pontuação própria individual da tarefa + complexidade + prioridade da tarefa + um ponto por prioridade processual), com prioridade da tarefa em cinco níveis de 0,2 a 1,0, menos pendências, maior intervalo desde último recebimento por sorteio, com preferência nesse critério para quem não recebeu por sorteio desde a implantação, depois sorteio em empate integral. Os intervalos consideram apenas sorteios desde a implantação. Fábio começa desmarcado e permite demonstrar ausência de sorteio nesse período. A prévia usa dados fixos de exemplo e não reproduz cálculos históricos reais.
- Sem pessoas selecionadas mostra estado vazio; limite inválido mostra orientação e retorna foco ao campo.
- Alterar o limite ou a seleção após uma sugestão invalida a prévia e exige nova simulação. A sugestão pode ser confirmada ou cancelada somente na prévia. Uma ação demonstra uma situação de conflito; nenhuma das ações chama servidor ou persiste alterações.
- A escala inicial de complexidade individual é 0,2; 0,4; 0,6; 0,8; 1,0. A pontuação própria é definida ou alterada individualmente por tarefa pela chefia ou administrador autorizado, em escala inteira de 1 a 5 pontos; quando não definida, usa 1 ponto sem gerar revisão por esse motivo. No exemplo: 2 + 0,6 + 0,6 + 2 = 5,2 pontos. Classificação individual, peso padrão, revisão no mês original e pesos vigentes na conclusão são explicados; edição e gravação reais dependem de design, contratos, autorização, persistência e validação posteriores.

## Limitações e pendências

Esta proposta não tem imagem própria aprovada, não prova conformidade visual e não substitui homologação com usuário ou teste real de leitor de tela. É necessário confirmar integração, acessibilidade, isolamento, concorrência, regras de elegibilidade e acesso a sigilo no servidor antes de uso efetivo. A escolha aleatória no exemplo é apenas demonstração em navegador e não define implementação de segurança ou auditoria.
