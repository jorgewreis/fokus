# @fokus/auth

Contratos compartilhados de identidade para o piloto Fokus Law.

`isVerifiedCloudIdentity` aceita apenas identidades com email verificado e MFA. `isLawSession`
valida sessões server-side que carregam um contexto organizacional obrigatório. `@fokus/auth/oidc`
verifica ID tokens RS256 usando discovery/JWKS do emissor configurado, validando audiência,
nonce, validade, email e evidência explícita de MFA.

O contexto `TenantContext` é escolhido pela API a partir do vínculo ativo da identidade verificada;
não é uma claim OIDC nem um valor confiável enviado pelo navegador. A biblioteca não faz login de
navegador nem armazena credenciais. O emissor OIDC e os desafios MFA pertencem ao Fokus Cloud;
esta biblioteca verifica os tokens emitidos pelo Cloud.
