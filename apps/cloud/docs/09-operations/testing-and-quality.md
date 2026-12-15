# Testes e qualidade

## Validacoes minimas

- Testes automatizados Laravel quando houver alteracao de backend.
- Validacao de sintaxe JavaScript quando houver alteracao de JS.
- Verificacao de links e assets quando houver reorganizacao de HTML, CSS ou arquivos publicos.
- Laravel Pint antes de considerar codigo PHP pronto.

## A complementar

- Matriz de testes por modulo.
- Testes de permissao.
- Testes de isolamento multiempresa.
- Testes de catalogo comercial e assinatura.

## Backoffice com servidor real (REI-793)

`npm run test:backoffice:real` (configuração `playwright.backoffice-real.config.mjs`, specs em `tests/browser/real/`) usa a interface real do backoffice contra o Laravel servido por `php artisan serve`, um MySQL descartável, login interno real com código TOTP e um stub local do Mercado Pago (`tools/mercado-pago-stub.mjs`). Diferente de `test:backoffice:visual`, nada é interceptado no navegador: permissões, segregação de funções, idempotência e persistência são as do servidor.

Cobertura: reembolso parcial com solicitação, aprovação e execução por pessoas diferentes, incluindo a paginação da lista; recusa de autoaprovação e do perfil comercial; tempo esgotado e resposta pendente do gateway sem segundo pedido; clique duplo em "Executar reembolso"; redução e cancelamento agendados e desfeitos na tela de assinaturas; navegação só por teclado com retorno de foco; lote de códigos de voucher (REI-798) criado pela tela, com o arquivo baixado na página, ativação, resgate de um código pelo checkout real e pelo webhook assinado, recusa do mesmo código para outra empresa e pausa que bloqueia o código restante.

Pré-requisitos, nesta ordem, a partir de `apps/cloud`:

1. MySQL descartável em `127.0.0.1` com o banco `fokus_backoffice_real` (ou `fokus_backoffice_real_<sufixo>`). A fixture recusa outro nome, outro host ou `APP_ENV=production`.
2. Ambiente: `APP_ENV=local`, `APP_URL=https://localhost:8443`, `DB_*` do banco acima, `SESSION_DRIVER=database`, `SESSION_SECURE_COOKIE=true`, `SESSION_COOKIE=__Host-fokuscloud-session`, `CACHE_STORE=database`, `MAIL_MAILER=array`, `QUEUE_CONNECTION=sync`, `MERCADO_PAGO_API_BASE_URL=http://127.0.0.1:8765`, `MERCADO_PAGO_ACCESS_TOKEN=test-only`, `MERCADO_PAGO_TIMEOUT=2`, `FOKUS_PLATFORM_SESSION_AUTHORITY_ENABLED=true`. Fora de produção, o nome do cookie vem de `SESSION_COOKIE` (`app/Support/SessionCookieSettings.php`); o prefixo `__Host-` exige cookie seguro, sem domínio.
3. Certificado autoassinado temporário para o proxy HTTPS, fora do repositório, em `SECURITY_PROXY_CERT` e `SECURITY_PROXY_KEY`.
4. `php artisan migrate:fresh --seed --force` e, em seguida, `BACKOFFICE_REAL_CREDENTIALS=<diretório temporário>/credenciais.json php tests/browser/real/fixture.php`. A fixture gera senhas e segredos TOTP novos a cada execução e recusa gravar dentro do repositório; o global setup salva ao lado desse arquivo o estado de sessão de cada administrador.
5. `npx playwright install chromium` e `npm run test:backoffice:real`. A configuração define `MERCADO_PAGO_WEBHOOK_SECRET` com um valor só de teste quando ele não vem do ambiente; o spec do lote assina o webhook do checkout com ele. O Playwright sobe o stub (porta 8765), o `php artisan serve --no-reload` com `PHP_CLI_SERVER_WORKERS=4` (porta 8000) e o proxy HTTPS (`https://localhost:8443`, saúde em `http://127.0.0.1:8444/up`); nenhum servidor já em execução é reaproveitado.

O global setup entra uma única vez com cada administrador, porque o servidor não aceita o mesmo código TOTP duas vezes na mesma janela de 30 s. Os cenários consomem pagamentos e estados irreversíveis: para repetir a suíte, refaça os passos 4 e 5. O job `backoffice-real-server` de `.github/workflows/application-quality.yml` executa a mesma sequência no CI.
