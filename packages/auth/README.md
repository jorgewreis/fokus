# @fokus/auth

Contratos compartilhados de identidade para o piloto Fokus Law.

`isVerifiedCloudIdentity` aceita apenas identidades com email verificado e MFA. `isLawSession`
valida as sessões server-side sem incluir organização ou permissões. `@fokus/auth/oidc`
verifica ID tokens RS256 usando discovery/JWKS do emissor configurado, validando audiência,
nonce, validade, email e evidência explícita de MFA.

Este pacote não faz login de navegador, não armazena credenciais e não é um emissor OIDC.
O Fokus Cloud ainda precisa implementar Authorization Code + PKCE e o MFA de clientes antes
de o fluxo de login centralizado estar disponível.
