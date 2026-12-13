# Módulo Expedições do Fokus para a 1ª Vara Crime

- Data da decisão: 04/12/2026
- Decisão de: Jorge (opção C na tarefa de 04/12, às 21h03)
- Atualizado em: 12/12/2026. Os itens 3 a 6 e as consequências foram reescritos para refletir o desenho em vigor desde 05/12/2026 (módulo exibido em iframe no shell da Vara, em `law.ios1vcrime.com.br`), conforme `deploy/law-dev/README.md` e o código de `apps/law-web` e `apps/law-api`. A versão de 04/12 (navegação de topo, `frame-ancestors 'none'` fixo e `law.fokuscloud.com.br`) está superada e permanece só como histórico, na seção "Histórico".
- Escopo: o módulo de Expedições, publicado no site fokus do CloudPanel e acessado a partir do site da 1ª Vara Crime de Ilhéus (ios1vcrime.com.br). O Fokus Law, em si, segue o contrato REI-505 sem alteração.

## Contexto

O piloto FOKUS-VARA (ADR-0002) é uma aplicação Next.js (`apps/law-web`) com Fastify (`apps/law-api`) e MySQL. A primeira entrega é um único módulo, Expedições, com Kanban, calendário de prazos e expedições com etapas. O site atual da Vara é PHP 8.2 num VPS Hostinger com CloudPanel, e os servidores entram nele com CPF e senha.

A versão anterior deste desenho fazia o próprio site da Vara atestar a identidade ao módulo, e o módulo exigia um código TOTP próprio. Essa solução foi retirada, porque o segundo fator passa a ser um requisito do Fokus Cloud, que é o emissor de identidade único.

## Decisão

1. **Emissor único.** O Fokus Cloud é o único emissor de identidade para o módulo. O login usa OIDC com PKCE pelos endpoints que o law-web já implementa (`/auth/login`, `/auth/callback`) e pelo `/auth/exchange` da law-api. O token precisa trazer MFA verificado, e a sessão Law só é criada depois disso. O REI-505 fica integralmente preservado.
2. **Contas dos servidores.** A chefia cria as contas do Fokus Cloud em lote, a partir da lista atual de usuários da Vara, sem cadastro individual. O vínculo com a pessoa é feito pelo CPF, que o Cloud envia como claim assinado, conforme o desenho do REI-535 (HMAC do CPF em `law_user_identity_links`). A criação em lote e o desenho de vínculo estão na issue a ser aberta a partir desta decisão.
3. **Acesso pelo site da Vara.** O item de menu do Fokus aparece no site da Vara somente quando `FOKUS_MODULE_URL` está configurada; sem ela, o item não aparece e a página responde 404. O módulo é exibido num iframe do shell da Vara. Com `FOKUS_SHELL_ENTRADA=1`, depois do login a `home.php` leva o usuário interno direto ao Fokus Law, aberto em página inteira; `/home.php?legado=1` mantém o menu antigo. Desligar o acesso é remover a variável, sem novo deploy de código.
4. **Enquadramento permitido por lista.** As origens que podem emoldurar o módulo vêm de `LAW_WEB_FRAME_ANCESTORS`, lida no build, e só aceita origens `https` sem caminho. Com a lista preenchida, o módulo envia `Content-Security-Policy: frame-ancestors 'self'` seguido das origens. **Com a lista vazia (padrão), mantém o comportamento fechado:** `frame-ancestors 'none'` e `X-Frame-Options: DENY`. No DEV a origem permitida é `https://dev.ios1vcrime.com.br`.
5. **Login em página inteira.** O Cloud recusa ser emoldurado, e os navegadores bloqueiam a navegação do topo sem clique do usuário. Por isso, dentro do iframe o módulo não redireciona sozinho: mostra o botão "Entrar", que abre o login em página inteira (`target="_top"`). Concluído o login, `LAW_WEB_POST_LOGIN_URL` (URL `https` absoluta) define para onde o usuário volta; sem ela, volta à home do módulo. O callback responde com uma página de continuação em vez de redirecionamento HTTP, porque o `form-action` do formulário de verificação do Cloud se aplicaria a todos os saltos de um redirecionamento e bloquearia o retorno ao shell da Vara em outra origem.
6. **Cookies.** O módulo é publicado em `law.ios1vcrime.com.br`, no mesmo site (domínio registrável) do shell da Vara. Os cookies de sessão e de CSRF são, portanto, de primeira parte mesmo dentro do iframe, com `Path=/`, `SameSite=Strict`, `Secure` (quando habilitado) e `HttpOnly` só no de sessão. Não há cookies particionados nem CHIPS neste desenho. O comportamento no Safari e no celular dentro do iframe ainda precisa ser validado (REI-691).
7. **Endereço fechado.** Uma regra de firewall do Cloudflare recusa a abertura direta do endereço do módulo, permitindo as chamadas do próprio módulo (`Sec-Fetch-Dest` `empty`, `script`, `style`, `image`, `font`, `worker`, `manifest`) e as navegações cujo `Referer` seja o site da Vara ou o Cloud. Ela não é um controle de autenticação: quem chega ao módulo ainda precisa do login do Cloud com MFA. A regra documentada em `deploy/law-dev/README.md` (passo 1) está na zona `fokuscloud.com.br`. **Não está registrada neste repositório a regra equivalente para `law.ios1vcrime.com.br`, nem a de produção;** isso é escopo das REI-688 e REI-690.
8. **Indexação.** Todas as rotas enviam `X-Robots-Tag: noindex, nofollow, noarchive`, e `robots.txt` bloqueia tudo.
## Consequências

- Cada servidor precisa de uma conta no Fokus Cloud com MFA ativo. Isso é um custo operacional real, e é o ponto que a chefia precisa aceitar.
- O site da Vara não emite identidade para o módulo, e não há segredo compartilhado entre os dois sistemas.
- O módulo depende de o shell da Vara e o módulo ficarem no mesmo site (`ios1vcrime.com.br`). Se o endereço do módulo mudar para outro domínio registrável, os cookies `SameSite=Strict` deixam de funcionar dentro do iframe, e o desenho precisa ser reavaliado.
- O login depende de navegação de topo (`target="_top"`) e de um retorno por `LAW_WEB_POST_LOGIN_URL`. Qualquer navegador que bloqueie essa navegação ou os cookies de primeira parte dentro do iframe quebra o acesso. Daí a validação em Safari, Edge e celular (REI-691) ser requisito antes da produção.
- O redirecionamento antigo do Cloudflare para `law.fokuscloud.com.br` foi retirado em 04/12 a pedido do Jorge, e o DNS e o certificado desse endereço continuam documentados em `deploy/law-dev/README.md`.
- A publicação existe somente no DEV (com dados de teste): o módulo em `law.ios1vcrime.com.br` e o emissor OIDC em `dev.fokuscloud.com.br`. Produção tem workflow próprio desde a Etapa 1 (`law-prod-deploy.yml`, REI-688) e endereço decidido em 13/12/2026 (`law.fokuscloud.com.br`; não há staging, o DEV é o ensaio), mas ainda não tem vhost, banco nem regra de firewall próprios, e depende do ok explícito do Jorge e do checklist da REI-694 (REI-689 e REI-690).
- O endereço de produção está em outro site registrável que o shell da Vara (`fokuscloud.com.br` × `ios1vcrime.com.br`). Pela consequência acima sobre `SameSite=Strict`, o desenho do iframe precisa ser reavaliado antes da entrada em produção; o item está no checklist da REI-694.
- Implantação e configuração: `deploy/law-dev/README.md`.

## Histórico

A decisão de 04/12/2026 (opção C) previa que o módulo **não** seria embutido: a página do menu levaria o usuário por navegação de topo a `law.fokuscloud.com.br`; o módulo enviaria `frame-ancestors 'none'` e `X-Frame-Options: DENY` sem exceção; e os cookies seriam de primeira parte nesse endereço, com `SameSite=Strict`. A regra de firewall permitia navegações com `Referer` do site da Vara (`ios1vcrime.com.br` e `dev.ios1vcrime.com.br`) ou do Cloud (`fokuscloud.com.br` e subdomínios). Os itens 1 e 2 (emissor único e contas em lote) não mudaram.

Desde 05/12/2026, conforme `deploy/law-dev/README.md`, o módulo passou a ser exibido em iframe e publicado em `law.ios1vcrime.com.br`. O motivo dessa mudança não está registrado neste repositório; confirmar com o responsável pela decisão antes de citá-lo aqui.
