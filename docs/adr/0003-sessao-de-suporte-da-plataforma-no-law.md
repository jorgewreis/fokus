# ADR-0003: Sessão de suporte do administrador da plataforma no Fokus Law

- Status: Aceito (aprovado pelo Jorge em 2026-12-09)
- Responsável pela decisão: Jorge, desenvolvedor
- Data: 2026-12-09
- Escopo: acesso do administrador da plataforma Fokus Cloud a qualquer unidade do Fokus Law, para suporte
- Origem: REI-662, alinhamento 3 da pergunta 10 (o administrador da plataforma pode alterar a tabela de transições em qualquer unidade, como suporte)

## Contexto

O administrador da plataforma do Cloud é uma conta separada (`platform_admins`), sem CPF, sem MFA OIDC e sem ligação com os usuários (`users`) que fazem login no Law. A sessão do Law (`law_sessions`) depende de atribuição, vínculo de identidade por CPF e perfil ativos na unidade, com chaves estrangeiras para essas tabelas. Um administrador sem vínculo com a unidade não consegue sessão hoje.

## Decisões já tomadas pelo Jorge (09/12/2026)

1. O acesso vem de um claim emitido pelo Cloud, vinculado a uma conta OIDC com MFA (um único emissor de identidade).
2. A sessão de suporte é curta e a unidade é escolhida ao entrar.

## Proposta

1. **Cloud.** Ligar cada administrador da plataforma a uma conta OIDC (`users`) com MFA, por vínculo explícito e auditado, e emitir o claim `fokus_platform_support` somente quando o administrador estiver ativo, sem bloqueio e com a permissão de suporte do papel, e só no token pedido pelo cliente OIDC do Law (REI-791, I5).
2. **Pacote de identidade.** `@fokus/auth` passa a ler o claim e a expô-lo na identidade verificada, sem mudar a exigência de `acr` e MFA.
3. **Law, nova sessão.** Tabela própria `law_support_sessions` (sem as chaves estrangeiras de atribuição), com unidade escolhida, validade de 30 minutos sem renovação e vínculo ao jti do token. O Law escolhe o tipo de sessão pelo claim e nunca por parâmetro do cliente.
4. **Autorização.** A sessão de suporte recebe um conjunto fixo e mínimo de permissões (inicialmente `work.read` e `work.catalog.manage` na unidade escolhida), sem acesso a dados de processo sigilosos, e é rejeitada em rotas fora dessa lista.
5. **Auditoria.** Toda ação grava autor, unidade, tipo de sessão `support` e motivo informado ao entrar. A alteração da tabela de transições já grava o autor.
6. **Tela.** Escolha de unidade e motivo no login de suporte, com aviso visível de modo suporte e contagem regressiva.
7. **Chamado (24/12/2026).** Por decisão do Jorge, o chamado informado ao entrar é registrado no próprio Cloud (`support_tickets`), ligado à empresa e à unidade. A página Suporte do Cloud pede o motivo, grava a entrada na auditoria e abre `/auth/support` com organização, unidade, chamado e motivo no fragmento do endereço, que o navegador não envia ao servidor. A tela só preenche os campos: a pessoa ainda confirma e passa pelo login com segundo fator. O limite de 5 entradas por chamado, pessoa e unidade continua no Law, que informa a contagem ao Cloud pela rota assinada `POST /internal/support-ticket-accesses`. A ficha da empresa, na aba Unidades, também leva a essa entrada pelo botão "Abrir no Law": usa o chamado aberto mais recente da unidade ou, sem nenhum, pede a abertura de um. O atalho não dispensa chamado, motivo, limite de entradas nem segundo fator.

## Riscos e controles

- Sessão roubada: validade curta, uma unidade, sem renovação e revogação pelo Cloud. A revogação (REI-791, I4) é a rota assinada `POST /internal/support-revocations` da law-api, que apaga as sessões de suporte da conta. O Cloud a chama depois do commit ao desvincular a conta e sempre que encerra as sessões do administrador (bloqueio, desativação, troca de perfil, redefinição do segundo fator e bloqueio por falhas). Se o Law estiver fora do ar, a operação no Cloud segue e o erro fica no log; a sessão de suporte vence em até 30 minutos.
- Escalada de privilégio: conjunto fixo de permissões e rejeição por lista, não por exclusão.
- Rastreabilidade: motivo obrigatório e auditoria com o autor em cada ação.

## Fora de escopo

Impersonação de usuário da unidade e acesso a dados sigilosos de processos.
