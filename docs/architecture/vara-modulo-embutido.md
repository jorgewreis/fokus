# Módulo Expedições do Fokus para a 1ª Vara Crime

- Data da decisão: 04/12/2026
- Decisão de: Jorge (opção C na tarefa de 04/12, às 21h03)
- Escopo: o módulo de Expedições, publicado no site fokus do CloudPanel e acessado a partir do site da 1ª Vara Crime de Ilhéus (ios1vcrime.com.br). O Fokus Law, em si, segue o contrato REI-505 sem alteração.

## Contexto

O piloto FOKUS-VARA (ADR-0002) é uma aplicação Next.js (`apps/law-web`) com Fastify (`apps/law-api`) e MySQL. A primeira entrega é um único módulo, Expedições, com Kanban, calendário de prazos e expedições com etapas. O site atual da Vara é PHP 8.2 num VPS Hostinger com CloudPanel, e os servidores entram nele com CPF e senha.

A versão anterior deste desenho fazia o próprio site da Vara atestar a identidade ao módulo, e o módulo exigia um código TOTP próprio. Essa solução foi retirada, porque o segundo fator passa a ser um requisito do Fokus Cloud, que é o emissor de identidade único.

## Decisão

1. **Emissor único.** O Fokus Cloud é o único emissor de identidade para o módulo. O login usa OIDC com PKCE pelos endpoints que o law-web já implementa (`/auth/login`, `/auth/callback`) e pelo `/auth/exchange` da law-api. O token precisa trazer MFA verificado, e a sessão Law só é criada depois disso. O REI-505 fica integralmente preservado.
2. **Contas dos servidores.** A chefia cria as contas do Fokus Cloud em lote, a partir da lista atual de usuários da Vara, sem cadastro individual. O vínculo com a pessoa é feito pelo CPF, que o Cloud envia como claim assinado, conforme o desenho do REI-535 (HMAC do CPF em `law_user_identity_links`). A criação em lote e o desenho de vínculo estão na issue a ser aberta a partir desta decisão.
3. **Acesso pelo site da Vara.** O item de menu "Fokus › Expedições (Fokus)" aparece no site da Vara somente quando `FOKUS_MODULE_URL` está configurada. A página do menu não embute o módulo: ela leva o usuário à navegação de topo para o endereço do módulo, porque o login do Cloud não deve rodar dentro de um iframe de outro site.
4. **Sem enquadramento.** O módulo envia `Content-Security-Policy: frame-ancestors 'none'` e `X-Frame-Options: DENY`, e não pode ser embutido por nenhum site.
5. **Cookies.** Como o módulo é acessado em navegação de topo, seus cookies são de primeira parte em `law.fokuscloud.com.br`, com `SameSite=Strict`. Não há cookies particionados nem CHIPS neste desenho.
6. **Endereço fechado.** Uma regra de firewall do Cloudflare recusa a abertura direta de `law.fokuscloud.com.br`. Ela permite requisições com `Sec-Fetch-Dest` de chamadas do próprio módulo (`empty`, `script`, `style`, `image`, `font`, `worker`, `manifest`) e navegações cujo `Referer` seja o site da Vara (ios1vcrime.com.br e dev.ios1vcrime.com.br) ou o próprio Cloud (fokuscloud.com.br e subdomínios). Ela não é um controle de autenticação: quem chega ao módulo ainda precisa do login do Cloud com MFA.
7. **Indexação.** Todas as rotas enviam `X-Robots-Tag: noindex, nofollow, noarchive`, e `robots.txt` bloqueia tudo.

## Consequências

- Cada servidor precisa de uma conta no Fokus Cloud com MFA ativo. Isso é um custo operacional real, e é o ponto que a chefia precisa aceitar.
- O site da Vara não emite identidade para o módulo, e não há segredo compartilhado entre os dois sistemas.
- O endereço `law.fokuscloud.com.br` precisa estar no certificado de origem e no DNS, e o redirecionamento antigo do Cloudflare foi retirado em 04/12 a pedido do Jorge.
- A publicação começa no DEV (`law.fokuscloud.com.br`, com dados de teste). Produção depende de aprovação própria e do checklist da REI-534.
- Implantação e configuração: `deploy/law-dev/README.md`.
