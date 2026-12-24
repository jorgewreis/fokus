# Operação de segurança em produção

## Responsáveis e segredos

Nenhum valor deve aparecer neste documento, em commits, logs de Actions ou tickets. O responsável registra no cofre a data, a versão, os consumidores e o próximo prazo de cada segredo.

| Segredo | Responsável | Consumidores | Rotação |
| --- | --- | --- | --- |
| `APP_KEY` | Infraestrutura e backend | Cookies, sessões e dados cifrados pelo Laravel | A cada 12 meses ou imediatamente após suspeita de exposição. Usar `APP_PREVIOUS_KEYS` durante a transição. |
| `MERCADO_PAGO_ACCESS_TOKEN` | Financeiro e backend | Cliente HTTP do gateway | A cada 90 dias ou após incidente; validar checkout e conciliação em homologação antes da troca. |
| `MERCADO_PAGO_WEBHOOK_SECRET` | Financeiro e backend | Assinatura de webhooks | A cada 90 dias ou após incidente. O segredo anterior pode ficar temporariamente em `MERCADO_PAGO_WEBHOOK_PREVIOUS_SECRETS`. |
| Credenciais de métricas de uso (`usage_ingestion_credentials`) | Backend e responsáveis pelas integrações | Cada origem que envia snapshots de uso (uma credencial por origem, presa a um produto) | A cada 90 dias ou após incidente: `php artisan usage:credentials rotate --id=<id> --grace=24`. O segredo anterior vale só durante a janela (0 a 168 h). Revogar com `usage:credentials revoke`. |
| Credenciais de e-mail e AWS | Infraestrutura | Envio de MFA, confirmação e recuperação | A cada 90 dias ou conforme o provedor; validar mensagens antes de revogar a credencial antiga. |
| SSH de deploy e token Cloudflare | Infraestrutura | GitHub Actions | A cada 90 dias ou após incidente; instalar a credencial nova, executar deploy de prova e revogar a antiga. |

### Procedimento de rotação

1. Criar a credencial nova no provedor/cofre, com acesso mínimo necessário e sem imprimi-la em terminal compartilhado ou Actions.
2. Aplicar a credencial nova em homologação e verificar login, MFA, checkout, webhook, snapshots de uso e e-mail conforme o segredo afetado.
3. Para HMAC de webhook, registrar o valor antigo no campo `*_PREVIOUS_SECRETS`, implantar o valor novo como principal e então alterar o emissor. Manter a sobreposição somente pelo período de retries previsto; remover o valor antigo e provar que ele passa a ser rejeitado. Para métricas de uso, rodar `usage:credentials rotate` com a janela necessária, instalar o segredo novo na origem e, ao fim da janela, conferir que o anterior é recusado (401).
4. Para `APP_KEY`, incluir a chave antiga em `APP_PREVIOUS_KEYS`, instalar a nova `APP_KEY`, recriar o cache de configuração e verificar leitura de dados cifrados e sessões. Remover chaves antigas somente após confirmar que os dados persistidos foram recifrados ou não dependem delas. [Laravel documenta a rotação com `APP_PREVIOUS_KEYS`](https://laravel.com/framework/docs/13.x/encryption#gracefully-rotating-encryption-keys).
5. Registrar data, responsável, testes, impacto nas sessões, rollback e momento de revogação no cofre ou registro operacional protegido. Nunca copiar o valor para o registro.

### Ensaio controlado e corte por grupos

O workflow `.github/workflows/security-homologation.yml` roda em runner efêmero com MySQL e Redis isolados, dados sintéticos e certificado HTTPS temporário. Ele não consulta o ambiente `production` nem injeta credenciais reais. O workflow automatiza regressões, CSRF, atributos de cookies, limites e inspeção de logs locais. A execução do workflow, por si só, não comprova acesso a um serviço externo nem substitui a homologação do provedor.

Antes do corte real, o responsável deve criar credenciais **de sandbox** nos provedores necessários e armazená-las apenas no ambiente GitHub `homologation` ou no cofre aprovado. Execute um ensaio por integração com contas e destinatários de teste: login/MFA e envio de e-mail; checkout e cancelamento Mercado Pago; webhook assinado, assinatura inválida, repetição e reconciliação; ingestão de uso; e acesso de deploy/Cloudflare. Confirme no provedor que não houve cobrança ou efeito em conta real. Inspecione o sink de logs de homologação usando os marcadores definidos em `tests/fixtures/security-log-canaries.json`; registre somente identificador do ensaio, sink, horário e resultado. A varredura do runner cobre arquivos locais e relatórios, mas não prova mascaramento em destinos remotos até que o ensaio seja consultado no próprio destino.

Faça o corte de produção em grupos independentes, com janela, responsável, plano de rollback e verificação de saúde após cada grupo:

1. **Integrações de menor acoplamento:** e-mail/AWS e Cloudflare. Instale a credencial nova, verifique um envio ou operação sintética permitida, então revogue a anterior.
2. **Integrações de aplicação:** segredo HMAC de uso e credenciais/token do Mercado Pago. Para HMAC, aceite temporariamente a chave anterior, troque o emissor, confirme eventos válidos e repetidos, e remova a anterior após o prazo de retry do provedor. Faça o teste real somente com o modo/conta apropriado e sem criar transação real.
3. **SSH de deploy:** instalar a nova chave pública no usuário de deploy, validar um deploy sem mudança funcional e só então revogar a chave antiga.
4. **`APP_KEY` por último e em janela própria:** aplicar o procedimento de chaves anteriores acima, validar sessões e dados cifrados, e comunicar a reautenticação esperada. Não combinar esta alteração com outro grupo.

Não agrupe alterações para “ganhar tempo”: cada etapa precisa de evidência de leitura/saúde e caminho de retorno antes de avançar. Para cada segredo, registrar no cofre a referência/versão, consumidores, horário, responsável, testes, período de sobreposição, revogação e rollback, sem registrar o valor. Credencial sem ensaio, sem confirmação do provedor ou sem evidência do sink continua pendente.

### Evidência dos testes dinâmicos

Abra o workflow de homologação por `workflow_dispatch` ou em uma pull request que toque código de aplicação, rotas, configuração ou testes. Exija sucesso de todas as etapas: suíte PHP em MySQL/Redis, navegação HTTPS com cookies seguros, token CSRF ausente/inválido/válido, limites de login e webhook e varredura dos marcadores sintéticos em logs e artefatos. O workflow retém o relatório do navegador por 14 dias; não habilite traces, screenshots ou vídeos com dados reais. Registre o ID da execução e o resultado no relatório de prontidão.

O workflow cobre o ciclo de expiração do cliente e revogação de sessão no conjunto PHP; a evidência dos dois guards deve incluir login/MFA, logout e revogação administrativa conforme os testes existentes. Os testes HTTP automatizados não comprovam o fluxo Sandbox do gateway: esse passo permanece separado e deve registrar falha/timeout, estado financeiro não confirmado, repetição segura e reconciliação concluída sem dados de pagamento nos logs.

## Publicação com SSH restrito

TCP 22 e 8443 ficam no UFW só para allowlist + WireGuard. Os runners do GitHub
Actions usam o túnel documentado em [deploy-wireguard.md](deploy-wireguard.md).
Não reabra 22 para o mundo nem as portas MySQL 3306/33060 fechadas pelo bind.

## Sessões e suporte

Em produção sem `SESSION_DOMAIN`, o cookie de sessão usa o prefixo `__Host-`, fica limitado ao host, exige HTTPS e usa o driver `database` para revogação. Para o MFA e a sessão do Cloud valerem em apex, `www` e demais hosts `*.fokuscloud.com.br`, defina `SESSION_DOMAIN=.fokuscloud.com.br`: o cookie passa a `__Secure-fokuscloud-session` com `Domain=.fokuscloud.com.br`, mantendo `Secure`, `HttpOnly`, `Path=/` e `SameSite=Lax`. Não use esse domínio pai no DEV se ele compartilhar o registrador com produção sem nome de cookie distinto. A mudança do nome ou do domínio do cookie encerra sessões antigas; usuários e administradores devem autenticar novamente. O acesso de suporte termina após 30 minutos absolutos, na próxima requisição ou pelo comando agendado `fokus:expire-support-sessions`, além da saída manual.

O MFA do backoffice usa aplicativo autenticador (TOTP), sem código por e-mail. O convite interno, a redefinição do autenticador e os demais e-mails do Cloud saem de `MAIL_FROM_ADDRESS` (padrão `suporte@fokuscloud.com.br`). Em produção, confirme no painel `MAIL_MAILER`, `MAIL_HOST` (`smtp.hostinger.com`), `MAIL_PORT` (`465` ou `587`), `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM_ADDRESS` e `MAIL_FROM_NAME` sem gravar segredo no repositório. No CloudPanel, deixe `MAIL_SCHEME` vazio (não use a palavra `null`: a string literal é rejeitada pelo Symfony e o login admin responde 503). O remetente deve ser a mesma caixa autenticada. O evento de auditoria `backoffice.mfa_delivery_failed` só aparece em registros antigos, do tempo do código por e-mail.

Após qualquer alteração de sessão, conferir em homologação o login dos dois guards, CSRF, logout, troca de senha, revogação de outra sessão e expiração do suporte. Em produção, conferir apenas os atributos dos cookies e respostas não mutáveis sem expor seus valores.

## Backup e restauração

A [auditoria de confiabilidade e matriz de recuperação](deployment-reliability.md) registra as limitações comprovadas em 08/11/2026: falha SSH em 28/09, intervalo superior a 48 horas e recuperação integral ainda não demonstrada. As metas abaixo não são garantias de RPO/RTO.

**Meta inicial:** ponto de recuperação de até 24 horas (RPO) e retorno em até 4 horas (RTO). O responsável por infraestrutura mantém backup diário do banco, `storage/app` e material necessário para reconstruir `.env`/configuração NGINX em cofre separado do servidor. Os arquivos devem ser cifrados, ter acesso restrito, retenção mínima de 30 dias e cópia fora do host de produção.

Antes de clientes reais e depois a cada trimestre:

1. Selecionar um backup recente e registrar identificador, horário e tamanho sem abrir dados pessoais no log.
2. Restaurar o banco em uma instância ou banco **isolado**, com credenciais próprias e saída de rede limitada. Restaurar arquivos necessários sem substituir produção.
3. Verificar conclusão sem erros, versão do esquema, contagem agregada das tabelas críticas (`users`, `companies`, `subscriptions`, `payments`, `platform_audit_events`) e integridade referencial. Não registrar linhas individuais ou documentos nos resultados.
4. Subir a aplicação isolada com segredos de teste e executar fluxos sintéticos de login e consulta; bloquear o envio real de e-mail e chamadas reais ao gateway.
5. Registrar tempo de backup, idade do ponto restaurado, duração da restauração, resultado, responsável e descarte seguro do ambiente isolado. Se RPO/RTO não forem atendidos, corrigir a rotina antes de liberar clientes.

O workflow `production-backup.yml` executa diariamente às 03:17 UTC e sob demanda. Ele usa `FOKUS_BACKUP_PASSPHRASE` do ambiente `production` para cifrar o dump consistente do MySQL e `storage/app` antes de armazená-los como artefato do GitHub Actions por 30 dias. O valor precisa ser gerado com alta entropia e guardado no cofre da equipe: o GitHub não permite recuperar seu valor depois. O próprio job decifra o artefato temporário em um MySQL isolado no runner, confere as tabelas críticas e extrai o armazenamento. Os artefatos enviados são apenas os arquivos cifrados e um manifesto SHA-256. Conferir o resultado diário; falhas de execução ou ausência de artefato são incidentes de backup.

Para uma restauração operacional, baixar um artefato de execução bem-sucedida, verificar `sha256sum --check manifest.sha256` e decifrá-lo com a senha do cofre em um host isolado. Depois, importar o dump em um banco vazio, extrair `storage-app.tar.gz`, seguir as verificações acima e medir o tempo completo. Nunca apontar esse procedimento ao banco de produção sem um plano de recuperação aprovado. O exercício automático prova que o backup recém-gerado é legível; o exercício trimestral com um artefato retido prova também a retenção e a recuperação operacional.

## Headers e roteamento

O arquivo `deploy/cloudpanel-legacy-redirects.conf` contém as regras NGINX do vhost HTTPS para headers de arquivos estáticos e passagem das rotas `/backoffice/` ao Laravel. Após aplicar a configuração ativa, executar `nginx -t`, recarregar NGINX e verificar GET anônimo em `/backoffice/` (redirecionamento) e `/api/backoffice/auth/me` (401). Conferir HSTS, CSP, `nosniff`, anti-frame e referrer em página, API, erro, redirecionamento e arquivo estático. O middleware Laravel cobre respostas geradas pela aplicação.

Há duas CSP, escolhidas pelo caminho (`SecurityResponseHeaders::policyFor` no Laravel e o `map $uri $fokus_content_security_policy` no NGINX):

- Backoffice (`/backoffice` e `/backoffice/*`), desde 14/12/2026 (REI-788): `script-src 'self'`, sem script inline, sem Google Tag Manager e com `connect-src 'self'`. O shell, a ativação de convite e os fragmentos de página carregam o código por arquivo em `public/backoffice/assets/js/`. `BackofficeSecurityTest` reprova script inline, manipulador `on...=` ou `javascript:` nas páginas do Backoffice.
- Demais páginas (site público, portal e Fokus Law): continuam com `unsafe-inline` em script, porque ainda usam scripts inline. Migrar esses scripts para arquivos antes de removê-lo.

Exceção com prazo: o Backoffice ainda permite `style-src 'unsafe-inline'`, porque o painel e componentes compartilhados escrevem atributos `style`. A remoção fica com a etapa de shell do redesenho (REI-792); o prazo será fixado quando essa etapa for agendada. O risco restante é injeção de CSS, bem menor que a de script.

Em produção o NGINX esconde a CSP do Laravel e envia a sua. Por isso a política do Backoffice só vale no ar depois de aplicar o `map` do topo de `deploy/cloudpanel-legacy-redirects.conf` no vhost (fora de qualquer `server`) e trocar os dois `add_header Content-Security-Policy` pela variável. Depois: `nginx -t`, recarregar e conferir com `curl -sI https://www.fokuscloud.com.br/backoffice/ativar` que `script-src` é só `'self'`, e com `curl -sI https://www.fokuscloud.com.br/` que o site público mantém a política anterior. `BackofficeSecurityTest` confere que as duas políticas do arquivo NGINX são iguais às do Laravel.

A fonte do Google importada em `public/backoffice/assets/css/base/typography.css` já é bloqueada pela CSP atual (`style-src` não libera `fonts.googleapis.com`); o Backoffice usa as fontes locais.
