# Manual do módulo Gestão de Contatos (Fokus Law)

Este manual descreve, em linguagem de cartório, o que cada tela do módulo Gestão de Contatos mostra e quem pode fazer o quê. O módulo cadastra as pessoas físicas e jurídicas da unidade e as vincula aos processos. Um link só aparece no menu para quem pode abrir a tela correspondente.

## Painel
Mostra quantas pessoas estão cadastradas na unidade, quantas são físicas e jurídicas, quantas entraram nos últimos 30 dias e quantas pessoas distintas atuam em cada papel nos processos (réu, vítima, testemunhas, defensores, promotor de justiça, assistente de acusação e terceiro interessado). Quem lê o cadastro (`person.read`) vê o Painel. Não há indicadores além desses.

## Contatos
Lista as pessoas da unidade em ordem alfabética, com busca por nome (ou nome fantasia) e filtro por natureza. A lista mostra até 200 pessoas; acima disso, o aviso pede uma busca mais precisa. Clicar no nome abre a ficha.

## Ficha da pessoa (janela)
A ficha abre em janela, sem página própria. Quem só lê vê os dados sem edição; quem gerencia o cadastro (`person.manage`) edita.
- **Natureza:** física ou jurídica, escolhida no cadastro e fixa depois.
- **Documentos:** CPF, CNPJ, RG, CNH, passaporte, OAB e outro. Os dígitos de CPF e CNPJ são conferidos e só pode haver um de cada por pessoa. O número é guardado cifrado.
- **Endereços:** vários por pessoa, sem consulta de CEP.
- **Telefones:** cada telefone tem categoria (Celular ou Fixo) e um deles é o principal. O DDD precisa existir, e a categoria precisa combinar com o número (celular tem 9 dígitos e começa em 9; fixo tem 8 dígitos). Número estrangeiro é aceito com "+".
- **Canais WhatsApp:** só registram o número de celular, com no máximo um principal. O sistema não envia mensagens por WhatsApp.
- **E-mails** e, na pessoa física, os **vínculos com pessoas jurídicas** (sócio, representante…).
- **Pessoa jurídica:** a ficha não tem data de constituição. Mostra só a quantidade de pessoas físicas vinculadas e de processos; **Ver lista completa** abre cada lista.
- **Processos em que atua:** exibe os vínculos que o perfil pode consultar e o papel da pessoa em cada um. A seção exige permissão de Processos. Vínculos fora da visibilidade do perfil ficam fora da ficha e dos totais por papel.

## Papel no processo
O papel (réu, vítima, testemunha, defensor, promotor, assistente de acusação, terceiro interessado) é definido no vínculo com cada processo. A mesma pessoa pode ter papéis diferentes em processos diferentes. Quem vincula é o card do processo (veja o [manual de Processos](processos-manual.md#pessoas)). Na busca de Vincular pessoa, cada resultado traz o documento mascarado e a cidade, para separar homônimos. O painel conta pessoas distintas por papel nos processos que o perfil pode consultar. O papel Réu só existe quando a unidade tem o adicional Réus.

## Nome repetido
Ao cadastrar ou renomear uma pessoa com o mesmo nome de outra da mesma natureza na unidade (sem diferença de acento ou caixa), o sistema avisa e pede confirmação ("Cadastrar mesmo assim"). A confirmação fica na Auditoria, sem dados pessoais. Não há unificação automática de cadastros.

## Exclusão
Magistratura e chefia com as permissões de consulta a processos e de exclusão de contatos podem excluir um cadastro sem vínculos após confirmação. A API recusa a exclusão se a pessoa ainda estiver vinculada a processos, se a empresa ainda tiver membros ou se houver histórico de prisão ou de lista de controle. A exclusão leva junto documentos, endereços e contatos e fica na Auditoria (`person.deleted`), só com a identificação da pessoa.

## Permissões
| Ação | Permissão | Perfis padrão |
|---|---|---|
| Ver Painel, lista e ficha | `person.read` | todos com acesso ao módulo |
| Cadastrar e editar | `person.manage` | Administrador, Magistrada, Chefia, Servidor |
| Excluir pessoa sem vínculo | `person.delete`, `process.read` e perfil Magistrada ou Chefia | Magistrada, Chefia |
| Vincular pessoa a processo | `process.create` e `person.read` | conforme o perfil |

## Regras do menu
O módulo aparece esmaecido, com aviso, se o plano da unidade não incluir Contatos. O Contatos do Law é independente do Contatos do Fokus Cloud: não há importação nem exportação entre eles.
