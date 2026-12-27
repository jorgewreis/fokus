# REI-514: consultas DataJud e DJEN

## O que existe

Fila no banco (`law_court_consultations`, migração 021), execução com tempo limite e repetição com
espera crescente, fonte e data de cada resultado, marca de novidade e as rotas
`GET`/`POST /processes/:cnj/consultations` e `POST .../seen` (`process.read`). A consulta só grava
nessa tabela e na auditoria: não cria, altera nem conclui tarefas, e não muda o processo.
Resultado vazio ou falha nunca é apresentado como inexistência de movimentação ou publicação.

## Conectores

`apps/law-api/src/court-sources.ts` traz os conectores DataJud (`POST` de busca por número de processo) e DJEN (`GET /api/v1/comunicacao` da API pública do Comunica PJe, sem autenticação, com até 100 itens por página). Em produção (que inclui o DEV) valem os endereços públicos do CNJ; as variáveis os substituem, e `off` desliga a fonte. Fora dela, cada um só é registrado quando seu endereço está no ambiente. O DataJud exige também a chave. Sem ela no Law, a consulta vai pelo Fokus Cloud (`POST /api/internal/law/datajud/search`, com a assinatura de serviço do convite), que devolve só o registro público. O Cloud escolhe a base pelo tribunal informado nos dados da unidade e, se ele não tiver o processo ou não for reconhecido, pelo tribunal do próprio número; a chave do CNJ é uma só para todos e, quando recusada, é lida na página oficial; processo com sigilo continua sem sair do Law. Variáveis: `LAW_DATAJUD_URL` e `LAW_DATAJUD_AUTHORIZATION` (valor completo do cabeçalho `Authorization`), `LAW_DJEN_URL` (`https://comunicaapi.pje.jus.br/api/v1/comunicacao`). Sem nenhuma fonte, o servidor responde `409 court_consultation_unavailable`. Nenhuma chave ou número de processo real está no repositório, e os testes usam respostas simuladas.

Resposta malformada ou status de erro é tratada como falha e vai para nova tentativa; nunca é gravada como resultado vazio.

O agendamento do `runDue` está ligado em `server.ts` quando
`LAW_COURT_WORKER_INTERVAL_MS` é um inteiro ≥ 1000. A primeira resposta com
registros marca novidade (REI-621); mudança posterior de conteúdo também.
Ainda faltam: a verificação dos formatos reais das respostas com a credencial
autorizada, os limites de uso de cada base e a paginação do DJEN (só a primeira
página é lida). Checklist operacional do ciclo no DEV: `rei-621-datajud-worker-dev.md`.

## Premissa, sujeita a confirmação

Processo com grau de sigilo maior que 0 não é enviado a base externa
(`409 court_consultation_restricted`). A UI explica o mesmo critério no
cadastro e no detalhe a partir do grau 1 / segredo de justiça (REI-669).
