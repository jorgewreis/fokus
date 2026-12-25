# Rotação da chave de assinatura do OIDC (REI-791, I8)

O Fokus Cloud assina o `id_token` do login com uma chave RSA (`FOKUS_OIDC_PRIVATE_KEY_PATH`, identificada por `FOKUS_OIDC_KEY_ID`). O Fokus Law confere a assinatura com a chave pública publicada em `/api/oauth/jwks.json`. Este documento descreve a troca planejada e a troca de emergência.

## Tempos que importam

| Item | Valor | Onde está |
| --- | --- | --- |
| Validade do `id_token` | 90 s | `OidcController::token` |
| Cache do JWKS indicado pelo Cloud | nenhum: `Cache-Control: no-cache, private`. Até a versão de 24/12/2026, 5 min | `OidcController::jwks` |
| Cache do JWKS na law-api | 5 min, em memória, por processo | `packages/auth/src/oidc.js` (`MAX_JWKS_AGE_MS`) |
| `kid` desconhecido na law-api | busca o JWKS de novo na hora, uma vez | `packages/auth/src/oidc.js` |

Se houver cache na borda (Cloudflare ou proxy) para `/api/oauth/jwks.json`, ele pode servir o JWKS antigo por até 5 min. Por isso a chave nova é publicada antes de virar a chave de assinatura.

## Troca planejada (sem interromper o login)

1. **Gerar a chave nova** fora do repositório, na pasta de chaves do ambiente, com permissão só para o usuário do Cloud:
   ```
   openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out <pasta-de-chaves>/oidc-2027-01.pem
   openssl pkey -in <pasta-de-chaves>/oidc-2027-01.pem -pubout -out <pasta-de-chaves>/oidc-2027-01.pub.pem
   chmod 600 <pasta-de-chaves>/oidc-2027-01.pem
   ```
2. **Publicar a chave nova só para verificação.** No `.env` do Cloud:
   `FOKUS_OIDC_PUBLISHED_PUBLIC_KEYS={"fokus-cloud-2027-01":"<pasta-de-chaves>/oidc-2027-01.pub.pem"}`.
   Recarregar a configuração (`php artisan config:cache`, quando o ambiente usa cache de configuração) e conferir que `/api/oauth/jwks.json` lista as duas chaves.
3. **Esperar ao menos 10 minutos** (cache do Cloud e da borda, mais o cache da law-api).
4. **Trocar a chave de assinatura.** `FOKUS_OIDC_PRIVATE_KEY_PATH=<pasta-de-chaves>/oidc-2027-01.pem`, `FOKUS_OIDC_KEY_ID=fokus-cloud-2027-01` e a chave antiga passa a ser a publicada só para verificação:
   `FOKUS_OIDC_PUBLISHED_PUBLIC_KEYS={"fokus-cloud-2026-01":"<pasta-de-chaves>/oidc-2026-01.pub.pem"}`. Recarregar a configuração.
5. **Conferir:** um login no Law funciona e o cabeçalho do `id_token` traz o `kid` novo.
6. **Depois de ao menos 10 minutos**, esvaziar `FOKUS_OIDC_PUBLISHED_PUBLIC_KEYS`, recarregar a configuração e apagar a chave privada antiga.

Registrar a troca no Linear com data, ambiente e os dois `kid`. Nunca colocar o conteúdo das chaves em issue, log ou repositório.

## Troca de emergência (chave privada exposta)

1. Gerar a chave nova (passo 1 acima).
2. Trocar direto a chave de assinatura (passo 4) **sem** publicar a antiga: `FOKUS_OIDC_PUBLISHED_PUBLIC_KEYS` fica vazio.
3. Reiniciar a law-api para esvaziar o cache do JWKS, que senão aceitaria tokens assinados com a chave exposta por até 5 min. Se houver cache na borda para `/api/oauth/jwks.json`, limpar também.
4. Encerrar as sessões do Law abertas no período, conforme o incidente, e registrar o incidente.

Tokens emitidos com a chave nova funcionam logo: o `kid` desconhecido faz a law-api buscar o JWKS de novo. Os logins que estavam em andamento durante a troca precisam ser refeitos.

## Limites

- O JWKS publica no máximo 8 chaves (a de assinatura e até 7 adicionais). A law-api aceita até 32.
- Uma chave adicional ilegível sai do JWKS com aviso no log, sem derrubar o login. A chave de assinatura ilegível derruba o JWKS e o login (503), como antes.
