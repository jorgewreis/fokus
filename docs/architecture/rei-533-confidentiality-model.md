# REI-533 — modelo de sigilo do Fokus Vara

## Fontes e escopo

A referência indicada pelo responsável do produto é o [Decreto Judiciário TJBA nº 218, de 20/03/2025, em texto compilado](https://www7.tjba.jus.br/secao/lerPublicacao.wsp?tmp.mostrarDiv=sim&tmp.id=39235&tmp.secao=9). A publicação trata dos níveis de sigilo de processos no PJe do TJBA e lista alterações posteriores. Ela é referência normativa para consulta; não é autorização institucional para o Fokus tratar dados judiciais.

O decreto descreve níveis 0 a 5 com nomes, sujeitos e exceções próprios do PJe. A política interna da REI-533 é intencionalmente mais restritiva e não deve ser apresentada como uma implementação equivalente do PJe:

| Grau interno Fokus | Regra definida na REI-533 |
| --- | --- |
| 0 | Público dentro da unidade |
| 1 | Segredo de justiça acessível aos servidores da Vara, à chefia e à magistratura |
| 2–5 | Magistrada e chefia; os demais somente após inclusão individual, feita pela magistrada ou chefia |

Decisão do responsável pelo produto em 04/12/2026: os perfis Magistrada e Chefia veem todos os graus. A leitura de grau 2–5 continua auditada, para todos os perfis.

Administradores de produto não recebem acesso ao conteúdo sigiloso. Acesso de suporte deve ser concedido por período limitado, com inclusão explícita e trilha de auditoria. A interface e as mensagens devem dizer que estes são graus internos do Fokus, sem afirmar que substituem ou replicam os controles do PJe.

## Controles exigidos

- Aplicar a verificação no servidor antes de devolver qualquer campo do processo, expedição ou tarefa.
- O usuário sem acesso não pode descobrir o item por lista, busca, painel, contador, histórico ou aviso.
- Registrar inclusão, retirada, autoinclusão e leitura de conteúdo sigiloso sem copiar o conteúdo para a trilha.
- Proteger as gravações de acesso direto ao banco e documentar cada pessoa autorizada.
- Manter fixtures e banco sintéticos até que exista autorização institucional documentada para o escopo pretendido.

## Decisões confirmadas e implementação

- Jorge confirmou que a inclusão em um processo se propaga ao processo inteiro e a todas as expedições e tarefas vinculadas.
- A API mantém concessões explícitas por identidade e processo, com início, validade opcional, revogação e trilha de concessão/revogação. O cadastro do processo sigiloso autoinclui quem o criou e audita essa decisão.
- Administradores não recebem exceção implícita. A inclusão de uma conta com perfil Administrador exige prazo final. A visibilidade de expedições e tarefas vinculadas herda a inclusão do processo.
- Leituras de conteúdo sigiloso geram eventos de auditoria sem copiar o conteúdo para o evento. Eventos ficam limitados à unidade/ator e à identificação interna do processo.

## Decisão técnica pendente

Para REI-535, CPF foi escolhido como identificador e o responsável solicitou um claim. O OIDC atual não entrega CPF com verificação de identidade civil; validar formato ou dígitos não prova que o CPF pertence à pessoa. Emitir o claim somente depois de existir um fluxo de verificação confiável e auditado.

## Autorização de piloto

Em 04/12/2026, o responsável pelo produto declarou que aprova o piloto, mas não há ato de autorização institucional anexado ao sistema. Esse registro de decisão interna não é autorização do Tribunal. O trabalho técnico continua limitado a dados sintéticos e ambientes de teste até o documento institucional e o escopo de produto, hospedagem e mensageria estarem registrados.
