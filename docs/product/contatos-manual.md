# Manual do módulo Gestão de Contatos (Fokus Law)

Este manual descreve, em linguagem de cartório, o que cada tela do módulo Gestão de Contatos mostra e quem pode fazer o quê. O módulo cadastra as pessoas físicas e jurídicas da unidade e as vincula aos processos. Um link só aparece no menu para quem pode abrir a tela correspondente.

## Painel
Mostra quantas pessoas estão cadastradas na unidade, quantas são físicas e jurídicas, quantas entraram nos últimos 30 dias e quantas pessoas distintas atuam em cada papel nos processos (réu, vítima, testemunhas, defensores, promotor de justiça, assistente de acusação e terceiro interessado). Quem lê o cadastro (`person.read`) vê o Painel. Não há indicadores além desses.

## Contatos
Lista as pessoas da unidade em ordem alfabética, 200 por página, com filtros por natureza, profissão e etiqueta e busca por nome, nome fantasia, CPF ou CNPJ. O CPF e o CNPJ precisam estar completos, com ou sem pontuação; o número não vai ao endereço da página. Quem tem sigilo acima do perfil não aparece na busca por documento. Os filtros de profissão e de etiqueta aparecem quando a unidade já usa alguma. Clicar no nome abre a ficha.

### Importar
Quem cadastra contatos (`person.manage`) envia uma planilha salva em CSV, com um contato por linha e até 500 por vez. **Baixar modelo** traz as colunas aceitas; só o nome é obrigatório. Várias profissões, etiquetas, telefones, WhatsApp ou e-mails na mesma célula são separados por `|`. Antes de gravar, o sistema confere cada linha:
- **pronta:** entra no cadastro;
- **nome repetido:** só entra se alguém marcar **Cadastrar mesmo assim**;
- **já está no cadastro**, pelo CPF ou CNPJ: fica de fora, e o cadastro existente não muda;
- **sigilo acima do perfil:** a conferência não avisa que o CPF ou CNPJ já está no cadastro; a linha é recusada na importação, que fica na Auditoria;
- **com erro** (CPF inválido, endereço incompleto…): fica de fora até a correção na planilha.

Endereços e contatos importados levam a procedência "Importação de planilha". Cada cadastro fica na Auditoria, e a importação também, com as quantidades.

### Exportar
Gera um CSV com o que a lista mostra (busca e filtros), nas mesmas colunas da importação. Exige a permissão de revelar documentos (`person.document.reveal`), por reunir dados de muitas pessoas. CPF e CNPJ completos só entram se forem pedidos. Pessoas com sigilo acima do perfil ficam de fora, com aviso. O arquivo leva até 5.000 contatos e só o primeiro endereço de cada um. Cada exportação fica na Auditoria, com a quantidade e se levou documentos.

## Duplicados
Reúne os pares de contatos parecidos da unidade: mesmo nome; mesmo primeiro e último nome com o mesmo nascimento; ou final de CPF ou CNPJ igual com o mesmo primeiro nome ou nascimento. Magistrada e chefia (`person.merge`) comparam as duas fichas e escolhem:
- **Unificar nesta:** a outra ficha sai, e o que faltava passa para a que fica. Pede um motivo e pode ser desfeita na ficha.
- **Não são a mesma pessoa:** o par sai da revisão e do aviso da ficha. Pode voltar em **Ver os pares marcados como pessoas diferentes**.

Nada é unificado sem a decisão de alguém.

## Ficha da pessoa (janela)
A ficha abre em janela, sem página própria. Quem só lê vê os dados sem edição; quem gerencia o cadastro (`person.manage`) edita.
- **Natureza:** física ou jurídica, escolhida no cadastro e fixa depois.
- **Documentos:** CPF, CNPJ, RG, CNH, passaporte, OAB e outro. Os dígitos de CPF e CNPJ são conferidos e só pode haver um de cada por pessoa. O número é guardado cifrado.
- **Profissão:** só da pessoa física, até 10. O campo sugere as já usadas na unidade e aceita uma nova.
- **Etiquetas:** até 10 por contato, de texto livre, para agrupar como a unidade quiser. Escrever de novo um nome já usado, sem acento ou em outra caixa, aproveita o existente. Um nome que ninguém mais usa sai das sugestões. Com sigilo acima do perfil, profissão e etiquetas ficam ocultas.
- **Endereços:** vários por pessoa, sem consulta de CEP.
- **Telefones:** cada telefone tem categoria (Celular ou Fixo) e um deles é o principal. O DDD precisa existir, e a categoria precisa combinar com o número (celular tem 9 dígitos e começa em 9; fixo tem 8 dígitos). Número estrangeiro é aceito com "+".
- **Canais WhatsApp:** só registram o número de celular, com no máximo um principal. O sistema não envia mensagens por WhatsApp.
- **E-mails** e, na pessoa física, os **vínculos com pessoas jurídicas** (sócio, representante…).
- **Pessoa jurídica:** a ficha não tem data de constituição. Mostra só a quantidade de pessoas físicas vinculadas e de processos; **Ver lista completa** abre cada lista.
- **Processos em que atua:** exibe os vínculos que o perfil pode consultar e o papel da pessoa em cada um. A seção exige permissão de Processos. Vínculos fora da visibilidade do perfil ficam fora da ficha e dos totais por papel.

## Papel no processo
O papel (réu, vítima, testemunha, defensor, promotor, assistente de acusação, terceiro interessado) é definido no vínculo com cada processo. A mesma pessoa pode ter papéis diferentes em processos diferentes. Quem vincula é o card do processo (veja o [manual de Processos](processos-manual.md#pessoas)). Na busca de Vincular pessoa, cada resultado traz o documento mascarado e a cidade, para separar homônimos. O painel conta pessoas distintas por papel nos processos que o perfil pode consultar. O papel Réu só existe quando a unidade tem o adicional Réus.

## Nome repetido
Ao cadastrar ou renomear uma pessoa com o mesmo nome de outra da mesma natureza na unidade (sem diferença de acento ou caixa), o sistema avisa e pede confirmação ("Cadastrar mesmo assim"). A confirmação fica na Auditoria, sem dados pessoais. Não há unificação automática; a revisão fica em [Duplicados](#duplicados).

## Exclusão
Magistratura e chefia com as permissões de consulta a processos e de exclusão de contatos podem excluir um cadastro sem vínculos após confirmação. A API recusa a exclusão se a pessoa ainda estiver vinculada a processos, se a empresa ainda tiver membros ou se houver histórico de prisão ou de lista de controle. A exclusão leva junto documentos, endereços e contatos e fica na Auditoria (`person.deleted`), só com a identificação da pessoa.

## Permissões
| Ação | Permissão | Perfis padrão |
|---|---|---|
| Ver Painel, lista e ficha | `person.read` | todos com acesso ao módulo |
| Cadastrar e editar | `person.manage` | Administrador, Magistrada, Chefia, Servidor |
| Importar planilha | `person.manage` | Administrador, Magistrada, Chefia, Servidor |
| Exportar contatos | `person.read` e `person.document.reveal` | Magistrada, Chefia |
| Revisar duplicados e unificar | `person.merge`, `process.read` e perfil Magistrada ou Chefia | Magistrada, Chefia |
| Excluir pessoa sem vínculo | `person.delete`, `process.read` e perfil Magistrada ou Chefia | Magistrada, Chefia |
| Vincular pessoa a processo | `process.create` e `person.read` | conforme o perfil |

## Regras do menu
O módulo aparece esmaecido, com aviso, se o plano da unidade não incluir Contatos. O Contatos do Law é independente do Contatos do Fokus Cloud: não há ligação automática entre eles. A importação aceita o CSV exportado pelo portal.
