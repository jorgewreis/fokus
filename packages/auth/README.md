# @fokus/auth

Contratos compartilhados de identidade para o piloto Fokus Law.

`isVerifiedCloudIdentity` aceita apenas identidades com email verificado e MFA. `isLawSession`
valida as sessões server-side sem incluir organização ou permissões. `@fokus/auth/oidc`
verifica ID tokens RS256 usando discovery/JWKS do emissor configurado, validando audiência,
nonce, validade, email e evidência explícita de MFA.

Este pacote não faz login de navegador nem armazena credenciais. O emissor OIDC e os desafios
MFA pertencem ao Fokus Cloud; esta biblioteca verifica os tokens emitidos pelo Cloud.
