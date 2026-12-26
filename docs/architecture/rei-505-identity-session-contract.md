# REI-505 — identidade e sessões

## Decisão

O Fokus Cloud é o provedor central de identidade. O Fokus Law usa OIDC Authorization Code
com PKCE (S256), `state` e `nonce`; o navegador não recebe tokens de acesso nem compartilha
o cookie do Cloud. O Next.js troca o código no servidor, valida o ID token e solicita ao
Fastify uma sessão própria, opaca e armazenada no servidor.

O ID token contém identificadores, evidências de autenticação e o nome cadastrado (`name`,
até 160 caracteres), usado apenas para exibição (REI-551). O Law grava o nome no vínculo da
unidade resolvida a cada entrada; sem nome utilizável, a entrada prossegue e o valor anterior é
mantido. `GET /auth/session` devolve `displayName` e `unitName`. CPF, e-mail e telefone não são
enviados. O token não carrega
organizações, permissões ou vínculos de acesso. Essas decisões pertencem às issues REI-506
e REI-507. A API valida a sessão em cada requisição; o estado React nunca concede acesso.

## Requisitos de protocolo

- Cliente público `fokus-law-web`, redirect URI exata e HTTPS fora de loopback local.
- Somente `response_type=code`, `scope=openid` e `code_challenge_method=S256`.
- Código de autorização curto, de uso único, vinculado ao redirect URI e ao PKCE verifier.
- ID token RS256 com `iss`, `sub`, `aud`, `iat`, `exp`, `auth_time`, `nonce`, `jti`,
  `email_verified=true`, `acr=urn:fokus:loa:2`, `amr` e método MFA explícito; `name` opcional.
- `auth_time` pode ser até 30 minutos anterior a `iat`: o Cloud reaproveita por esse tempo o autenticador confirmado na
  mesma sessão (decisão de 14/12/2026). Os dois limites mudam juntos (`MFA_REUSE_SECONDS` no Cloud, `MAX_AUTHENTICATION_AGE_SECONDS` em `packages/auth`).
- TOTP ou código de recuperação de uso único deve ser verificado pelo Cloud. `amr`/`acr`
  só são emitidos após essa verificação; login comum ou MFA apenas no Backoffice não contam.
- O Next valida assinatura, emissor, audiência, nonce, validade, email verificado e MFA;
  encaminha o token somente ao Fastify por canal servidor-servidor.
- O Fastify repete a validação criptográfica, impede replay de `jti` e emite cookie host-only
  HttpOnly para a sessão Law. Cookies Cloud e Law não são compartilhados.

## Sessão e proteção de requisições

O cookie de sessão é aleatório, host-only, `HttpOnly`, `SameSite=Strict`, `Path=/` e `Secure`
em HTTPS. O valor armazenado é o hash do identificador. Um cookie CSRF não HttpOnly contém
HMAC vinculado à sessão; métodos mutáveis exigem igualdade do cookie e do cabeçalho CSRF,
além do `Origin` exato. CORS permite credenciais apenas para a origem configurada.

O protótipo local usa armazenamento em memória e dados sintéticos. O serviço recusa iniciar
em produção até existir armazenamento persistente com revogação por usuário e consumo atômico
de `jti`. A política piloto não expira por inatividade; logout manual e suspensão/revogação
encerram sessões. Configuração de produção, chaves e ativação do provedor não fazem parte
desta alteração.

## Estado da integração

O Cloud publica discovery/JWKS e authorization/token endpoints, valida PKCE, usa códigos
curtos de uso único e exige senha recente mais TOTP ou código de recuperação. O pacote
compartilhado valida tokens RS256; Next e Fastify estabelecem a sessão própria do Law.
O Fastify permanece bloqueado em produção até receber armazenamento persistente e atômico.
Produção também exige provisionar a chave RSA e o redirect URI em ambiente seguro; nenhum
segredo ou deploy é incluído nesta alteração.
