# Vouchers

## Finalidade

Vouchers concedem beneficios comerciais para a contratacao de sistemas e planos.

## Beneficios suportados

- `trial_free`: assinatura gratuita conforme a duracao definida;
- `percentage`: desconto percentual;
- `fixed`: desconto em valor fixo;
- `commercial_credit`: credito comercial aplicado conforme regra do voucher.

Para Trial Free, o desconto corresponde a 100% e os campos de percentual e valor devem permanecer bloqueados no formulario.

## Aplicacao

Um voucher pode ser vinculado a:

- um sistema e um plano especifico;
- um sistema e todos os seus planos.

O plano escolhido deve pertencer ao sistema informado.

## Valores

O desconto deve ser calculado sobre o preco vigente do plano no momento do resgate. O cadastro pode exibir a base atual para conferencia, mas o valor final deve ser recalculado no backend.

O percentual deve estar entre 0 e 100. Valores monetarios devem usar BRL com duas casas decimais. O backend nunca deve confiar apenas no calculo feito pelo navegador.

## Validade, beneficio e status

O cadastro deve exigir inicio da validade igual ou posterior a hoje e fim da validade posterior ao inicio. A duracao do beneficio e informada separadamente.

As datas inicial e final do cadastro representam somente a janela de validade do voucher, ou seja, o periodo em que o codigo pode ser resgatado. A duracao do beneficio comeca na ativacao pela empresa ou usuario e nao na data inicial do voucher.

No resgate, `benefit_starts_at` recebe a data efetiva da ativacao e `benefit_ends_at` e calculada a partir de `benefit_duration`. Um trial anual ativado em 15/09/2026 termina em 15/09/2027, ainda que a validade do voucher termine antes ou depois.

Status comerciais:

- `ativa`: pode ser resgatado;
- `suspensa`: temporariamente bloqueado para reservas novas;
- `encerrada`: arquivado; não volta a `ativa` nem a `suspensa` (a API responde 422);
- `expirada`: derivado automaticamente quando a data final passou.

O estado expirado nao deve depender de alteracao manual.

## Limites

Cada voucher pode possuir:

- limite total de resgates;
- limite de resgates por empresa;
- lote de códigos individuais, um por empresa (REI-798; veja [Lote de códigos individuais](#lote-de-códigos-individuais)). No voucher de lote a tela não pede limite total: cada código vale uma vez, então os resgates ficam limitados aos códigos emitidos.

O codigo pode ser gerado automaticamente ou informado manualmente, sempre com validacao de unicidade.

## Snapshot do resgate

Cada resgate deve preservar, no minimo:

- codigo e voucher;
- sistema e plano;
- preco-base;
- tipo e valor do beneficio;
- valor efetivamente descontado;
- preco final;
- periodo concedido;
- assinatura criada;
- empresa que utilizou o voucher.

Isso preserva a auditoria mesmo depois de alteracoes no catalogo.
## Reserva e crédito comercial

A tentativa de checkout cria uma reserva temporária de 30 minutos. Ela consome os limites para impedir concorrência, mas não é resgate confirmado. Aprovação confirma uma única reserva; abandono, falha, cancelamento ou expiração a libera.

Pausa e arquivamento bloqueiam reservas novas. Uma reserva feita antes, cujo pagamento já começou, é confirmada se a aprovação chegar dentro dos 30 minutos: o cliente já pagou com o desconto. O evento `billing.voucher_redemption_confirmed` grava `voucher_status_at_confirm` com a situação do voucher nesse momento. A reserva vale enquanto `expires_at` for maior que o instante atual; no instante exato do vencimento ela já está expirada. A confirmação trava o voucher antes da reserva, na mesma ordem do checkout.

## Lote de códigos individuais

Um voucher com `code_mode=batch` não é resgatado pelo próprio código: cada empresa usa um código individual do lote. Regras do domínio:

- cada código tem um prefixo de 2 a 6 caracteres e 20 símbolos Crockford base32 sorteados com `random_int`, no formato `FKS-XXXX-XXXX-XXXX-XXXX-XXXX`;
- o banco guarda só o digest SHA-256 do código normalizado (maiúsculas, sem espaços nem hífens), o número de série e os 4 últimos símbolos; o código em claro sai uma única vez, no CSV da geração;
- o lote nasce `aguardando_confirmacao` e só aceita resgate depois de `ativo`;
- o código vale uma vez (UNIQUE em `voucher_redemptions.voucher_code_id`) e uma empresa usa no máximo um código de cada lote (decisão D3, padrão);
- código desconhecido, já resgatado, revogado, reservado por outra tentativa ou de lote não ativado recebe a mesma mensagem: "Voucher inválido ou indisponível.";
- o código compartilhado só é comparado em vouchers `single`; um código único com formato de lote (22 a 26 caracteres do alfabeto dos lotes) é recusado no cadastro;
- a ordem de travas é voucher, código e reserva; "reservado" é derivado das reservas vivas, nunca gravado;
- depois da trava do voucher, as contagens de limite, a reserva viva do código e a regra D3 usam leitura com trava (`FOR SHARE`): no MySQL em REPEATABLE READ uma leitura simples veria a fotografia tirada antes da espera e deixaria passar a segunda reserva;
- o laboratório `tests/Isolated/VoucherConcurrencyMySqlLabTest.php` prova no MySQL descartável três corridas (duas empresas no mesmo código, uma empresa com dois códigos do lote, confirmação duplicada) e roda junto do laboratório de idempotência na homologação Linux;
- a migração é aditiva e a reversão recusa apagar códigos gerados.

### API do lote

Todas as rotas ficam em `/api/backoffice` e exigem `platform.vouchers.manage`. Gerar, ativar, descartar e revogar exigem também o superadministrador (403 para os demais).

| Ação | Rota | Resultado |
|---|---|---|
| Criar voucher de lote | `POST /vouchers` com `code_mode=batch` | sem código compartilhado; `code` é recusado |
| Gerar lote | `POST /vouchers/{voucher}/code-batches` `{quantity, prefix?, reason}` | 201, CSV `nº;código` com BOM, `no-store`, `X-Fokus-File-Sha256` e `X-Fokus-Batch-Id` |
| Listar lotes | `GET /vouchers/{voucher}/code-batches` | lotes com contagens por situação, inclusive `reservado`, e `generated_by_name` |
| Ativar | `POST …/code-batches/{batch}/activate` `{confirm_saved: true}` | 409 fora de `aguardando_confirmacao` |
| Descartar | `POST …/code-batches/{batch}/discard` `{reason}` | todos os códigos revogados; 409 depois da ativação |
| Revogar lote | `POST …/code-batches/{batch}/revoke` `{reason}` | `{revogados, em_pagamento, resgatados}`; códigos com pagamento em andamento ficam de fora |
| Revogar um código | `POST …/code-batches/{batch}/codes/{serial}/revoke` `{reason}` | 409 "Este código está em pagamento agora; tente novamente após a conclusão ou expiração (até 30 min)." com pagamento em andamento, e 409 fora de disponível; revogado é definitivo |
| Relatório | `GET …/code-batches/{batch}/report` | CSV `nº;final;situação;resgatado em`, sem código em claro |
| Consulta | `POST /vouchers/code-lookup` `{code, voucher_id?}` | número de série, final, situação, data do resgate e, só para código resgatado, `company_name`; com `voucher_id`, só procura naquele voucher e o 404 diz "Código não encontrado neste voucher."; 20 consultas por minuto por admin |

Permissões por ação:

| Ação | Quem pode |
|---|---|
| Gerar, ativar, descartar, revogar lote, revogar um código | superadministrador (com `platform.vouchers.manage`) |
| Listar lotes, baixar o relatório, consultar um código | qualquer perfil com `platform.vouchers.manage` |

A listagem de vouchers (`GET /vouchers`) traz `batch_code_count` (códigos emitidos, sem os lotes descartados) e `pending_batch_count` (lotes que aguardam a confirmação do arquivo).

Cada ação grava um evento `backoffice.voucher_code_batch_*` sem código em claro nem digest. O sanitizador de auditoria também redige chaves `code_hash` e `plain_code`.

### Tela do lote no Backoffice

Na página Vouchers, o cadastro oferece "Código único compartilhado" ou "Lote de códigos individuais". No lote, a pessoa informa a quantidade (1 a 1.000; "Cada código pode ser usado uma única vez, por uma empresa.") e não há código compartilhado.

- Ao criar, a tela gera o lote e mostra um painel com "{N} códigos gerados. Este arquivo só pode ser baixado agora; o Fokus não guarda os códigos.", a impressão do arquivo (8 primeiros caracteres de `X-Fokus-File-Sha256`) e o botão "Baixar códigos (CSV)", que passa a "Baixar novamente". O arquivo fica só na memória da página; fechar o painel revoga a URL e apaga os bytes.
- "Ativar lote" só fica disponível depois do download e da caixa "Salvei o arquivo em local seguro". "Descartar lote" pede confirmação.
- Sair antes de ativar (Esc, fechar o painel, trocar de página ou fechar a aba) pede confirmação: "Os códigos ainda não foram confirmados como salvos. Sair mesmo assim? O lote ficará inativo até ser descartado." Um lote pendente reaberto depois só pode ser descartado, porque o arquivo não existe mais.
- O detalhe mostra "Lote · {N} códigos · {R} resgatados · {D} disponíveis" e, por lote, "Gerado por {nome} em {data} · arquivo emitido uma única vez · impressão do arquivo {8 caracteres}", com relatório de situação, revogação do lote e revogação de um código pelo número.
- A consulta aceita só o código exato e nunca lista os códigos: mostra número, final, situação e data do resgate, e a empresa quando o código foi resgatado.
- Pausar ou arquivar um voucher de lote mostra as contagens reais antes de valer: os códigos ainda não usados deixam de ser aceitos, pagamentos já iniciados podem ser concluídos em até 30 minutos e os resgates confirmados não são afetados. Revogar o lote avisa que códigos já enviados a clientes deixam de funcionar e informa à parte os que estavam em pagamento.
- A lista mostra o selo "Lote · {N} códigos", o uso `{R} / {N}` e o selo "Aguardando confirmação" enquanto houver lote pendente.

O checkout aceita até 10 tentativas falhas de voucher em 10 minutos para a mesma empresa, o mesmo usuário ou o mesmo IP; a seguinte responde 429 com "Muitas tentativas. Aguarde alguns minutos e tente novamente.", inclusive para um código válido. Só a falha conta. Os valores vêm de `VOUCHER_FAILED_ATTEMPTS` e `VOUCHER_FAILED_ATTEMPTS_DECAY_SECONDS`. A contagem acontece fora de transação, porque com o cache em banco um rollback apagaria o contador. commercial_credit é um valor fixo aplicado somente à primeira cobrança, limitado ao valor cobrado, sem saldo remanescente ou recorrência.

Após o primeiro resgate, regras comerciais, elegibilidade e valor são imutáveis. O snapshot confirmado inclui também código, produto, plano, ciclo, empresa, assinatura, base, desconto, valor final e período do benefício.

## Ativação de assinatura pendente com Trial Free

Uma assinatura em `aguardando_pagamento`, sem pagamento aprovado, pode ser
ativada no Backoffice por `POST /api/backoffice/subscriptions/{id}/free-voucher`
com `voucher_code`. O endpoint protegido reutiliza as verificações de
elegibilidade, reserva e confirmação do voucher; a futura página de vouchers
pode chamar o mesmo endpoint. O resgate e a ação do administrador interno são
auditados.

Antes de conceder acesso, a API consulta a pré-aprovação pendente e a cancela
no Mercado Pago. O pagamento pendente passa a `cancelado`; a assinatura fica
`ativa` sem pré-aprovação recorrente, com vigência até `benefit_ends_at`.
Eventos atrasados dessa cobrança cancelada não podem alterar o benefício.

O comando `fokus:expire-free-voucher-subscriptions`, agendado a cada hora,
suspende a assinatura quando o benefício termina. Reativação, upgrade e
downgrade não substituem uma contratação paga. Um novo checkout para o mesmo
produto encerra a assinatura gratuita suspensa ao criar a nova assinatura
pendente; somente a confirmação do novo pagamento ativa o acesso pago.


## Voucher durante ampliação de assinatura

Uma ampliação elegível preserva o benefício `trial_free` vigente até o vencimento
original. Ela não cria cobrança, não consome outro resgate e não reinicia o prazo.
O preço-base da nova composição fica registrado separadamente do valor gratuito.
O tipo de benefício concedido permanece no snapshot; editar ou suspender o cadastro
do voucher não transforma em paga uma gratuidade já concedida e ainda vigente.

A elegibilidade considera produto, plano e a regra de módulos do voucher. O contrato
existente considera elegível a composição que contém pelo menos um módulo da lista
permitida, quando essa lista é informada. Os novos resgates guardam essas restrições
em `snapshot.eligibility`; para resgates anteriores, sem esse campo, a verificação
usa as restrições atuais do cadastro do voucher. Limites de resgate não são
reaplicados à manutenção de um benefício já concedido.

Se a nova composição não for elegível, a confirmação é bloqueada e pede um novo
voucher gratuito elegível. Portal e backoffice oferecem esse campo na revisão.
O novo código passa por validade, produto, plano, módulos e limites de uso; seu
prazo começa na confirmação. Benefícios substituídos não provocam suspensão antes
do vencimento do benefício atual e não voltam a valer após o término do substituto.

Em assinaturas pagas, vouchers de percentual, valor fixo ou crédito são aplicados
somente à diferença proporcional da ampliação, conforme informado na revisão;
eles não alteram o preço recorrente. O voucher é reservado por 30 minutos e
confirmado com a aplicação da alteração. Se a reserva expirar antes da confirmação
do pagamento, a composição não é aplicada e o pagamento identificado é devolvido.
O cliente pode refazer a solicitação com um código elegível.

Aplicar um novo `trial_free` a uma ampliação de assinatura paga interrompe a
recorrência existente antes de liberar o benefício. Sem recorrência ativa, uma
assinatura não pode passar a um valor pago por uma alteração de composição: precisa
de um voucher gratuito elegível ou de uma nova contratação paga.
