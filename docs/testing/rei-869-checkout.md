# REI-869 · homologação de ambiente, acesso e shell

Execução em 18/12/2026. Checkout avaliado em `develop`, commit `aed37e3b06cb31503fb386090aed1e20574c583a`. Workflow de DEV [50266551818](https://github.com/jorgewreis/fokus/actions/runs/50266551818), artefato `law-dev-rehearsal-aed37e3b06cb31503fb386090aed1e20574c583a`. Ambiente consultado em `law.ios1vcrime.com.br`, emissor OIDC `dev.fokuscloud.com.br`, shell legado `dev.ios1vcrime.com.br`.

## Resultado

**A REI-869 segue sem aceite final enquanto faltam os testes autenticados no DEV.** O teste ponta a ponta anônimo alcançou o login Cloud, mas a sessão exige TOTP e não foi fornecida uma conta de teste autorizada. Login autenticado, logout, sessão expirada e retorno autenticado permanecem pendentes. Os testes locais não substituem a verificação dos perfis no DEV. A REI-870 continua bloqueada até o checkout desta etapa ficar completo.

## Evidências observadas

| Cenário | DEV |
| --- | --- |
| `/signed-out` | 200 em desktop e celular. Cabeçalhos de no-store, nosniff, CSP frame-ancestors limitada e HSTS presentes. |
| `/auth/login` | 307 para o emissor Cloud. `state`, `nonce`, desafio PKCE S256 e callback DEV conferidos. Cookies OIDC Secure e HttpOnly, escopo `/auth/callback`, duração 300 segundos. |
| `/expedicoes` anônimo e refresh | A chamada `/api/auth/session` retorna 401 `unauthenticated`; entrada leva a `/entrar` do Cloud. A limitação de sessão anônima e o refresh da página foram reproduzidos. |
| `/legado/naoexiste` | 404, mensagem de tela não encontrada e link de retorno visível. |
| Shell PHP | A raiz encaminha para o início do Cloud via OIDC. Após a autenticação, o retorno ao shell não foi verificado. |
| Cookies anônimos | Sessão PHP host-only para `dev.ios1vcrime.com.br`; sessão Cloud host-only `__Host-fokuscloud-session`; cookies temporários Law ficam no host Law e no caminho do callback. Nenhum valor foi registrado. |
| Escrita via navegador | Zero requisições não idempotentes na navegação automatizada. |
| Logs de entrada | Uma requisição GET a `/api/health/ready` com marcador sintético de consulta retornou 200 e um `x-request-id`. O marcador e a URL integral apareceram no log geral do Nginx de entrada. O id de resposta não foi localizado nesse log. O log da API continha o id e não o marcador. A requisição não continha identidade ou dado real. |

**Risco que bloqueia o aceite.** O vhost Law efetivo no CloudPanel registra `access_log ... main`, formato que contém `$request` e `$http_referer`. A política versionada `infra/law/nginx.conf` declara `law_private`, que omite URL, query e referer e inclui o identificador upstream. A inspeção confirma que o formato privado ainda não foi aplicado ao vhost do DEV. O canário confirmou que consultas arbitrárias são preservadas pelo formato atualmente ativo. Como o fluxo OIDC traz parâmetros de autenticação na URL, revisar e corrigir o ingresso antes de liberar a etapa de componentes. Nenhuma configuração do servidor foi alterada durante este teste.

## Suítes executadas localmente

Dados de teste inventados e recursos locais isolados.

- API unitária — 804 passaram, 151 ignorados, nenhum falhou.
- Web unitária — 375 passaram.
- MySQL 8.4 descartável — todas as suítes concluídas, 167 testes passaram; migrations verificadas, dois itens sintéticos, snapshot conferido e restauração de backup validada com 11 itens. O runner encerrou os recursos exclusivos da execução.
- Web Playwright — 440 passaram em 9,3 minutos. Cobriu sessão anônima e expirada, retry, logout sintético com CSRF, perfil autorizado e negado simulado, OIDC da camada autenticadora por testes unitários, erros 404/503, shell legado e cabeçalhos.
- Cloud OIDC — 22 testes, 123 assertions passaram.
- `npm audit --audit-level=high` — zero vulnerabilidades. Guarda de segredos rastreados passou.
- `npm run typecheck` — concluído sem saída de erro.
- `npm run lint` — aguardando conclusão final neste registro.
- A página DEV `/signed-out` foi renderizada no Chromium 160 em 1440 × 900 e 390 × 844. Ambos sem rolagem horizontal, overlay ou erros de JavaScript da página. A autenticação alcançou a tela do provedor; a tela Cloud contém um erro de console reportado pelo navegador, sem prova de falha no fluxo. A rota de login e seu formulário foram visíveis.
- O navegador compartilhado Cloud não iniciou. A conferência visual foi feita com Playwright e imagens locais fora do Git, `/workspace/rei869/dev-1440-saida.png` e `/workspace/rei869/dev-390-saida.png`.

## Pendente para retirar o bloqueio

1. Aplicar o formato privado no vhost Law do DEV por meio da correção operacional apropriada.
2. Repetir o canário, confirmar a ausência da query e a correlação entre `upstreamRequestId` e `x-request-id`.
3. Concluir o teste autenticado no DEV com contas de homologação autorizadas, uma com acesso e outra negada. Verificar login/MFA, URL direta, refresh, logout, expiração, sessão revogada e retorno ao site da Vara.
4. Confirmar navegação do PHP legado e ausência de gravação nesse sistema.
5. Reavaliar se REI-870 pode avançar após um checkout verde.

O acesso usado foi restrito a GET e à listagem/leitura do log necessário para correlacionar a consulta sintética. Nenhum dado real, sessão de usuário ou segredo foi lido, copiado ou publicado.


## Revalidação do Nginx DEV · 18/12/2026

Após a aplicação, pelo operador do servidor, do formato `law_private` no vhost e da supressão do error log local do Law, repeti o canário de leitura em `/api/health/ready` com uma consulta sintética. A resposta foi HTTP 200. O `x-request-id` apareceu uma vez no log do Nginx e uma vez no log da API. O marcador e a URL completa não apareceram em nenhum dos logs. `nginx -t` passou após a alteração. O canário não incluiu identidade nem dados reais. A configuração agora precisa permanecer sob o controle operacional documentado, pois fica fora do repositório.


## Login e acesso autenticado DEV · confirmação do usuário

Após o usuário informar que concluiu o login e conferiu os acessos, fiz uma leitura agregada e sem identificadores dos logs da API. No período recente, apareceram 2 trocas OIDC com resposta 204, 3 consultas de sessão 200 e 3 consultas de autorização 200. As demais consultas anônimas terminaram em 401. Nenhum identificador pessoal, cookie ou conteúdo de resposta foi lido. Isso comprova atividade autenticada no DEV e registra a verificação manual relatada pelo usuário. Logout, expiração e retorno pós-login pelo shell ainda não foram confirmados neste checkout.


## Fechamento do checkout manual · 18/12/2026

O usuário confirmou que também concluiu os fluxos manuais pendentes de logout, expiração de sessão e retorno ao site da Vara após autenticação. Registro da confirmação do usuário; a identidade dos perfis e os dados de sessão não foram inspecionados. Somado aos testes automatizados aprovados e à revalidação do Nginx DEV, o checkout da REI-869 foi confirmado. A continuidade da homologação pode avançar para REI-870.
