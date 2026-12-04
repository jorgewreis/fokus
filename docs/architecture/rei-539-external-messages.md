# REI-539: mensagens externas

## O que existe

Montagem dos textos e prévia, sem envio. `GET /workspaces/:spaceId/notifications/message-preview`
(`work.read`) devolve o resumo por e-mail (só contagens) e a mensagem de mensageiro de cada aviso
não lido de quem pede, com processo, réu, tarefa ou documento pendente e sistema, inclusive em
processo sigiloso (decisão do Jorge). Só entra o que o usuário lê no momento; leitura de grau 2 ou
mais é auditada.

## O que não existe, e do que depende

Não há provedor, contato cadastrado, verificação de contato, agendamento nem envio. Dependem de:

- escolha do mensageiro prioritário e conta no provedor de e-mail e de mensagens, com credenciais
  guardadas fora do repositório;
- horários de envio e se o usuário pode recusar o envio;
- conferência de que a autorização do tribunal abrange a transmissão por mensageiros.

Quando houver provedor: contato verificado por código antes de qualquer conteúdo, envio apenas a
usuário do sistema com acesso ao item no momento do envio, e auditoria de cada envio.
