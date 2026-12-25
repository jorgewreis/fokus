# ADR-0005: Mapa de endereços dos produtos

- Status: Aceito
- Responsável pela decisão: Jorge, desenvolvedor
- Data da decisão: 2026-12-13
- Escopo: endereços públicos de produção e de DEV de todos os produtos do monorepo `jorgewreis/fokus` (Cloud, Law, Admin, Lead, Styles e os que vierem)
- Complementa: [ADR-0002](0002-fokus-vara-pilot-parallel-architecture.md) e [Módulo embutido da Vara](../architecture/vara-modulo-embutido.md), quanto ao endereço do Law DEV

## Contexto

O monorepo serve cinco produtos, mas cada endereço foi escolhido na hora em que o produto precisou de um:

- o Cloud DEV ficou em `dev.fokuscloud.com.br`;
- o Law DEV ficou em `law.ios1vcrime.com.br`, dentro do domínio da Vara, porque precisava estar no mesmo site do shell da Vara em DEV;
- o Admin é um caminho do Cloud (`/backoffice`);
- `lead.fokuscloud.com.br` só redireciona para a página do produto;
- `styles.fokuscloud.com.br` já serve a documentação do Styles.

Sem uma regra, cada produto novo repete a discussão, e o DEV do Law ensaia um desenho diferente do de produção.

## Atualização de deploy automático · 19/12/2026

Todo deploy do Cloud e do Law passa a disparar automaticamente após push validado: Cloud DEV em `develop`, Cloud produção em `main`, Law DEV em `develop`, Law produção em `main`. O Cloud de produção valida a aplicação e executa homologação Linux isolada sobre o mesmo SHA antes da publicação. O Law de produção exige evidência bem-sucedida do mesmo commit no DEV e CI aplicável verde; em merge de PR, só publica se a árvore do commit ensaiado corresponder à árvore integrada. Falha de gate ou smoke deixa a release anterior ativa. `workflow_dispatch` e `rollback_to` permanecem para operações manuais.

A aprovação manual no environment `law-prod` foi removida por decisão de 19/12/2026. A publicação automática do Law continua condicionada ao provisionamento de OIDC, vhost, banco, firewall e secrets da REI-689/690, além do checklist REI-694. Até que existam, o workflow falha antes da ativação; isso não autoriza usar dados reais.

## Um só Fokus Law · 24/12/2026

Decisão de Jorge. Hoje existem dois sistemas com o mesmo nome: o Law que funciona dentro do Cloud (`/portal/fokus-law`), usado por empresas em produção, e o módulo novo (`apps/law-web` e `apps/law-api`), que nasceu no piloto da Vara.

- **Os dois passam a ser um só, o módulo novo, em `law.fokuscloud.com.br`.** É o único endereço do produto. Sem sessão, ele leva à tela de login do Cloud e, depois dela, de volta ao Law.
- **Os endereços antigos redirecionam para ele.** `ios1vcrime.com.br` só muda depois que os dados da Vara estiverem no Law, na etapa 10 do plano de produção: até lá, é nele que a unidade trabalha. `/portal/fokus-law` redireciona quando a última empresa sair do Law do Cloud.
- **O DEV continua sendo ambiente de ensaio,** com dados fictícios e sem divulgação, e passa a `law-dev.fokuscloud.com.br`, conforme a seção "Transição do Law DEV".
- **Ordem: a Vara primeiro, os escritórios depois.** Uma empresa de advocacia só muda quando o módulo novo tiver as funções que ela usa e os dados dela estiverem transferidos e conferidos. O Law do Cloud é desligado depois da última transferência.
- **Durante a transição,** o login leva ao módulo novo só a empresa que tem unidade ativa ligada a ele; as demais seguem no Law do Cloud (`AuthController::allUseNewLaw`).

O módulo novo ainda não atende advocacia: faltam o perfil de escritório e as funções próprias dele em contatos, tarefas, processos e audiências.

## Decisão

### Regras

1. **Um produto, um subdomínio de primeiro nível de `fokuscloud.com.br`.** Nada de segundo nível (`law.dev.fokuscloud.com.br`): o certificado gratuito do Cloudflare (Universal SSL) só cobre `*.fokuscloud.com.br`.
2. **Produção usa `<produto>.fokuscloud.com.br`; DEV usa `<produto>-dev.fokuscloud.com.br`.** A exceção é o Cloud DEV, que continua em `dev.fokuscloud.com.br`. Ele é o emissor OIDC do DEV, e trocar o endereço invalidaria todos os clientes cadastrados nele.
3. **O login é sempre no Cloud do mesmo ambiente.**
   - Produção: `https://www.fokuscloud.com.br/entrar`.
   - DEV: `https://dev.fokuscloud.com.br/entrar`.
   - Os produtos não têm tela de login própria: cada um é um cliente OIDC, com callback em `https://<endereço do produto>/auth/callback`.
   - Um produto de DEV só aceita o emissor do Cloud DEV, e um de produção só o do Cloud de produção.
4. **O DEV não é indexado e só tem dados sintéticos:** `X-Robots-Tag: noindex, nofollow, noarchive` em todas as respostas, como o Law DEV já faz.
5. **Um produto novo segue a mesma regra.** O endereço é reservado no DNS quando houver o primeiro deploy, não antes.

### Mapa

| Produto | Produção | DEV | Situação em 13/12/2026 |
|---|---|---|---|
| Cloud: portal, catálogo, área do cliente e login | `www.fokuscloud.com.br` (o apex redireciona para `www`) | `dev.fokuscloud.com.br` | Os dois no ar |
| Law: produto jurídico, incluindo o site da Vara, que o Law serve no mesmo endereço | `law.fokuscloud.com.br` | `law-dev.fokuscloud.com.br` | Produção com DNS e regra de firewall, ainda sem publicação. O DEV está em `law.ios1vcrime.com.br` e muda conforme a seção "Transição do Law DEV" |
| Admin: backoffice da Fokus | `admin.fokuscloud.com.br` | `admin-dev.fokuscloud.com.br` | Hoje é `/backoffice` dentro do Cloud; sem DNS |
| Lead | `lead.fokuscloud.com.br`, reservado ao aplicativo | `lead-dev.fokuscloud.com.br`, reservado | Hoje redireciona para `www.fokuscloud.com.br/produtos/fokus-lead`, e continua assim até o aplicativo existir. A página de venda fica no Cloud |
| Styles: documentação e vitrine | `styles.fokuscloud.com.br` | `styles-dev.fokuscloud.com.br`, só se for preciso | Produção no ar |

Endereços antigos:

- `ios1vcrime.com.br` redireciona para `law.fokuscloud.com.br` em produção, conforme a decisão de 13/12 registrada no [módulo embutido](../architecture/vara-modulo-embutido.md).
- `law.ios1vcrime.com.br` e `dev.ios1vcrime.com.br` ficam no ar só durante a transição do DEV. Depois, redirecionam para `law-dev.fokuscloud.com.br`.

## Opções consideradas para o DEV

- **`<produto>-dev`, escolhida.** Fica no primeiro nível, usa o certificado gratuito e tem uma regra fácil de lembrar.
- **`<produto>.dev` ou `dev.<produto>`.** São mais organizados, mas ficam no segundo nível e exigem certificado pago (Advanced Certificate Manager) para cada nível.

## Consequências

### Cookies e sessão

Todos os produtos, de produção e de DEV, ficam no mesmo site registrável (`fokuscloud.com.br`). Para o navegador, uma requisição de `dev.fokuscloud.com.br` para `law.fokuscloud.com.br` é *same-site*, então `SameSite=Strict` não separa um produto do outro, nem o DEV da produção. Por isso:

- **Cookies host-only:** nenhum produto define `Domain=` nos cookies, e todos ficam presos ao próprio subdomínio.
- **Prefixo `__Host-` em produção:** os cookies de sessão e de CSRF usam o prefixo. Ele obriga `Secure`, `Path=/` e a ausência de `Domain`, o que impede um subdomínio de gravar um cookie que sobreponha o de outro (*cookie tossing*). Isso vale inclusive para um DEV comprometido contra a produção. O Law já cumpre: com HTTPS, usa `__Host-law_session` e `__Host-law_csrf` (`apps/law-api/src/auth.ts`). O Admin e o Lead adotam o prefixo desde o início, e o Cloud deve ser conferido.
- **CSRF:** cada produto mantém o próprio token. A proteção do `SameSite` não basta entre subdomínios.

### Admin em subdomínio próprio

O Admin passa a ter sessão, cabeçalhos e regras de firewall próprios, e pode ficar atrás do Cloudflare Access sem afetar o portal dos clientes.

A mudança exige:

- um cliente OIDC próprio ou a mesma sessão do Cloud, a decidir na fatia do Admin;
- tirar `/backoffice` do Cloud, mantendo um redirecionamento por um período.

### Transição do Law DEV

O módulo do Law só funciona dentro do iframe se ele e o shell da Vara estiverem no mesmo site registrável. Por isso, o Law DEV não pode mudar para `law-dev.fokuscloud.com.br` enquanto o shell do DEV continuar no PHP legado em `dev.ios1vcrime.com.br`: os cookies `SameSite=Strict` deixariam de chegar dentro do iframe.

A mudança acompanha a mesma etapa de produção, em que o Law passa a servir o site da Vara, e segue esta ordem:

1. **DNS:** registro `law-dev` na zona `fokuscloud.com.br`, com proxy, apontando para o VPS do Law DEV.
2. **Servidor:** domínio e certificado no CloudPanel, com o mesmo vhost do Law DEV atual.
3. **Cloud DEV:** acrescentar `https://law-dev.fokuscloud.com.br/auth/callback` ao cliente OIDC do Law. O endereço antigo continua cadastrado até o fim da transição.
4. **Variáveis do Law DEV:**
   - na API: `CORS_ORIGIN`, `CLOUD_OIDC_REDIRECT_URI` e `LAW_WEB_POST_LOGIN_URL` com o endereço novo;
   - no GitHub, environment `law-dev`: `LAW_DEV_WEB_ORIGIN` igual a `https://law-dev.fokuscloud.com.br`, e `LAW_DEV_FRAME_ANCESTORS` vazio ou só com o próprio endereço, porque o shell passa a ser servido no mesmo site.
5. **Firewall:** a regra de produção que bloqueia a abertura direta do Law precisa ser revista antes, porque com o shell no próprio Law a abertura direta passa a ser o acesso normal. A mesma regra revista vale para o `law-dev`.
6. **Deploy e conferência:** deploy pelo `law-dev-deploy.yml`, seguido do roteiro de homologação.
7. **Saída do domínio antigo:** só depois de tudo conferido, `law.ios1vcrime.com.br` e `dev.ios1vcrime.com.br` redirecionam para o endereço novo.

Esta seção registra as decisões de endereço de 13/12/2026; o processo atual de deploy e seus gates estão descritos na atualização de 19/12/2026 acima.
