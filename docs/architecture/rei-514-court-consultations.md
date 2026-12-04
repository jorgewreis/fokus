# REI-514: consultas DataJud e DJEN

## O que existe

Fila no banco (`law_court_consultations`, migração 021), execução com tempo limite e repetição com
espera crescente, fonte e data de cada resultado, marca de novidade e as rotas
`GET`/`POST /processes/:cnj/consultations` e `POST .../seen` (`process.read`). A consulta só grava
nessa tabela e na auditoria: não cria, altera nem conclui tarefas, e não muda o processo.
Resultado vazio ou falha nunca é apresentado como inexistência de movimentação ou publicação.

## O que não existe

Não há conector real com DataJud nem DJEN: o servidor não registra fonte, responde
`409 court_consultation_unavailable` e não executa nada. Faltam endereço e credencial de cada base,
limites de uso, agendamento do `runDue` e a autorização para consultar com números reais. A tela
depende da aprovação do protótipo (REI-540).

## Premissa, sujeita a confirmação

Processo com grau de sigilo maior que 0 não é enviado a base externa
(`409 court_consultation_restricted`).
