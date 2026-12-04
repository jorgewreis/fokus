# Módulo do Fokus embutido no site da 1ª Vara Crime

- Data: 04/12/2026
- Decisão de: Jorge
- Escopo: exclusivamente o sistema da 1ª Vara Crime de Ilhéus (ios1vcrime.com.br). O produto Fokus Law segue o contrato REI-505 sem alteração.

## Contexto

O ADR-0002 prevê o piloto FOKUS-VARA em Next.js (`apps/law-web`) e Fastify (`apps/law-api`). A primeira entrega não é o Fokus Law completo: é um único módulo, Expedições (Kanban, calendário de prazos e expedições com etapas), aberto dentro do site atual da Vara, na mesma hospedagem. O site da Vara é PHP 8.2 num VPS Hostinger (KVM 1, Ubuntu 24.04 com CloudPanel), com usuários próprios que entram com CPF e senha.

O REI-505 exige identidade do Fokus Cloud via OIDC com MFA. Pedir aos servidores da Vara um novo cadastro no Fokus Cloud não foi aceito para este sistema.

## Decisão

1. **Identidade.** O site da Vara atesta o usuário já autenticado com uma asserção HS256 de 60 s, de uso único, enviada por POST de formulário a `/api/auth/legacy-bridge` (emissor `FokusModuleBridge` no repositório do site; verificador `apps/law-api/src/legacy-bridge.ts`). A asserção leva `sub` = `id_usuario`, CPF e nome. A API confere assinatura, emissor, audiência (`fokus-law-legacy-bridge`), validade, origem (`Origin` igual ao site) e `jti`.
2. **Segundo fator.** A asserção não abre sessão. Ela cria uma etapa pendente de 5 minutos (cookie `__Host-law_bridge_pending`). O módulo exige TOTP (RFC 6238, SHA-1, 6 dígitos, 30 s): cadastro por QR Code no primeiro acesso e código nos seguintes. São permitidas 5 tentativas por etapa, e o mesmo passo de tempo não pode ser reutilizado. Só então nasce a sessão Law com `mfaMethods: ['totp']`. A exigência de MFA do REI-505 fica preservada, e o que muda é apenas a origem da identidade.
3. **Segredos.** Os segredos TOTP são guardados cifrados com AES-256-GCM (`LAW_TOTP_ENCRYPTION_KEY`), em `law_user_totp_factors`. O CPF não é armazenado: a etapa pendente guarda apenas o HMAC (`cpf_hash`), como as sessões.
4. **Vínculo e autorização.** O usuário só entra se tiver vínculo ativo em `law_user_unit_assignments` e papel em `law_user_unit_roles` com `issuer` = `LAW_LEGACY_BRIDGE_ISSUER` e `subject` = `id_usuario` do site. A autorização fina continua sendo do próprio módulo.
5. **Hospedagem.** O módulo é publicado no site fokus que já existe no CloudPanel do mesmo VPS e responde em `https://law.fokuscloud.com.br` (decisão do Jorge, 04/12/2026). O nginx encaminha `/` para o law-web (127.0.0.1:3400) e `/api/` para a law-api (127.0.0.1:3401), na mesma origem. A configuração do site PHP da Vara não é tocada. O law-web envia `Content-Security-Policy: frame-ancestors` apenas para a origem do site da Vara.
   Como o iframe liga dois sites diferentes, os cookies do módulo usam `SameSite=None; Secure; Partitioned` (CHIPS, `LAW_COOKIE_SITE=cross-site-embed`). Eles ficam particionados pelo site que embute o módulo e não são compartilhados com outros sites. O CSRF continua protegido pela conferência de `Origin` e pelo token. O Safari tem suporte a CHIPS desde a versão 18.4, com relatos de falhas, e precisa estar na homologação.
6. **Ativação.** A ponte só existe com `LAW_LEGACY_BRIDGE_ENABLED=true`. Sem ela, nenhuma rota da ponte é registrada.

## Consequências

- Recuperação do autenticador perdido: por ora, um administrador apaga a linha do usuário em `law_user_totp_factors`, e o cadastro por QR Code reaparece no próximo acesso. Uma tela administrativa fica como trabalho futuro.
- O segredo da ponte é compartilhado entre o `.env` do site (`FOKUS_BRIDGE_SECRET`) e o `api.env` do módulo (`LAW_LEGACY_BRIDGE_SECRET`). Para trocá-lo, os dois lados precisam ser atualizados juntos.
- A publicação começa embutida no DEV da Vara (`dev.ios1vcrime.com.br`). Produção depende de aprovação própria e do checklist da REI-534.
- Implantação e configuração: ver `deploy/law-dev/README.md`.
