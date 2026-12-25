# Backoffice Fokus Cloud

## Papel

O Backoffice Fokus Cloud e o centro de administracao interna da plataforma. Ele
existe para que a equipe interna da Fokus governe dados comerciais,
assinaturas, vouchers, auditoria e indicadores da operacao sem depender de
alteracoes manuais em seeders, frontend ou banco de dados.

O Backoffice pertence ao Fokus Cloud, pois administra capacidades comuns da
plataforma. Ele nao pertence ao Fokus Law ou ao Fokus Lead, embora gerencie
produtos, planos, funcionalidades, assinaturas e vouchers desses produtos.

## Objetivo da v1

A primeira versao deve permitir implementar a operacao comercial interna com
seguranca e rastreabilidade suficientes para substituir manutencoes tecnicas
recorrentes do catalogo.

O escopo inicial cobre:

- catalogo comercial;
- assinaturas;
- vouchers;
- dashboard operacional;
- indicadores financeiros;
- auditoria;
- gestao comercial de empresas e clientes.

## Fora do escopo da v1

Decisao do Jorge em 14/12/2026 (REI-794): o suporte a clientes que o codigo ja
implementa fica no escopo da v1 e esta descrito em [Cadastro assistido de
empresas](#cadastro-assistido-de-empresas) e em [Suporte a
clientes](#suporte-a-clientes).

Ficam fora do escopo inicial:

- acesso operacional aos dados internos do Fokus Lead;
- configuracoes gerais da plataforma fora do dominio comercial;
- emissao fiscal, quando nao estiver vinculada ao fluxo de billing definido.

### Cadastro assistido de empresas

Decisao do Jorge em 14/12/2026 (REI-790, achado S10): fica no escopo, como o
codigo ja faz.

- Ao criar a empresa, o administrador interno define a senha inicial do
  responsavel e registra o aceite dos Termos de Uso e da Politica de
  Privacidade em nome dele. O aceite e gravado em `legal_acceptances`
  (versao 1.0). Quem o fez fica no evento `backoffice.company_created`, porque a
  linha de `legal_acceptances` nao guarda o autor.
- Ao editar a empresa, o administrador pode corrigir razao social, nome, CPF e
  e-mail do responsavel. A troca de CPF ou e-mail nao encerra as sessoes abertas
  do cliente nem o avisa.

### Suporte a clientes

Decisao do Jorge em 14/12/2026 (REI-794): fica no escopo, como o codigo ja faz.
Toda acao abaixo exige a permissao indicada, gera auditoria e nunca expoe senha,
segredo do autenticador ou token.

| Acao | Quem pode | Como funciona |
| --- | --- | --- |
| Usuarios do portal | `platform.users.view` consulta; `platform.security.manage` cria | O diretorio lista contas internas e de empresas. A criacao convida um usuario `gestor` ou `usuario` para uma empresa ativa com assinatura do Fokus Law, conferindo CPF e e-mail contra contas existentes. |
| Redefinicao assistida de senha | `platform.security.manage` | Exige motivo e numero de chamado. O cliente recebe um link de criacao de senha e um aviso de que o pedido partiu do suporte; o administrador nunca ve nem define a nova senha por esse fluxo. |
| Redefinicao do autenticador do cliente | `platform.security.manage` | Apaga o segredo TOTP, invalida codigos de recuperacao e encerra as sessoes do cliente, numa unica transacao com a auditoria. O sistema gera o numero de chamado. |
| Acesso de suporte ao Fokus Law | Superadministrador | Exige assinatura do Law, vinculo ativo do usuario na empresa e motivo com pelo menos 10 caracteres. A sessao de suporte tem origem registrada, assinatura de uso unico e e encerrada pelo Cloud. |

Quando uma acao exigir correcao documental ou validacao de identidade alem do
que esta descrito aqui, ela deve ser documentada em fluxo proprio antes de
entrar no Backoffice.

## Acesso e identidade interna

O acesso ao Backoffice usa o cartão administrativo exibido na home por
`/?acesso=administrativo` e a area
protegida em `/backoffice`.

A identidade interna deve usar `platform_admins`, e-mail, senha e MFA
obrigatorio por aplicativo autenticador (TOTP). O e-mail serve apenas para o
convite e para a redefinicao do autenticador. Essa identidade e separada da conta global de cliente
em `users`.

As sessoes do Backoffice usam guard separado do portal do cliente. Uma sessao
de cliente nao autoriza rotas `/api/backoffice`, e uma conta interna nao deve
aparecer como usuario de empresa.

Contas internas devem ser bloqueadas de forma rigida apos tentativas invalidas
conforme politica de seguranca. O desbloqueio deve ser feito por
superadministrador e gerar auditoria.

## Perfis internos

| Perfil | Papel | Limite principal |
| --- | --- | --- |
| `superadministrador` | Governa o Backoffice, usuarios internos, seguranca, publicacao final, auditoria completa e excecoes comerciais. Gera, ativa, descarta e revoga lotes de códigos de voucher. | Deve ser usado apenas por pessoas responsaveis pela operacao da plataforma. |
| `administrador_comercial` | Cria e edita catalogo, planos, funcionalidades, precos e vouchers. Consulta os lotes de códigos, o relatório de situação e um código exato. Consulta auditoria do dominio comercial permitido. | Nao gerencia usuarios internos, seguranca, publicacao final nem auditoria completa. |

Permissoes internas possuem escopo `platform` e nao podem ser concedidas por
perfis de empresa como `admin`, `gestor` ou `usuario`.

## Modulos da v1

| Modulo | Finalidade |
| --- | --- |
| Hoje | Exibir o que espera uma decisao da equipe, os prazos proximos, os indicadores do mes e a situacao dos servicos. |
| Catalogo comercial | Administrar produtos, planos, funcionalidades, precos, composicoes, status e publicacao. |
| Assinaturas | Consultar assinaturas, historico, snapshots, status, troca de plano e acoes controladas. |
| Vouchers | Administrar vouchers, regras de beneficio, validade, limites, status e uso, inclusive lotes de códigos individuais. |
| Empresas e clientes | Consultar e gerir informacoes comerciais da empresa e o cadastro assistido do responsavel. |
| Usuarios e suporte | Diretorio de usuarios, convites, redefinicoes assistidas e acesso de suporte ao Fokus Law. |
| Auditoria | Registrar e consultar eventos sensiveis do Backoffice conforme perfil interno. |
| Usuarios internos | Gerenciar contas e perfis internos do Backoffice, apenas por superadministrador. |
| Interessados | Acompanhar pedidos de interesse em produtos, com a permissao `platform.product_interests.manage`. |

### Navegacao por permissao

Decisao de 14/12/2026 (REI-793): o menu mostra so o que o perfil pode abrir, com a
mesma permissao que a API exige. O administrador comercial ve Planos e Modulos
(`platform.catalog.manage`); Produtos continua com o superadministrador. Um grupo do
menu sem nenhum item visivel some inteiro. Rota negada mostra "Voce nao tem acesso a
esta pagina" e endereco desconhecido mostra "Pagina nao encontrada", os dois sem
trocar de pagina em silencio. Itens sem tela pronta (Configuracoes, Editar perfil,
Alterar senha, Sessoes ativas, Eventos do sistema e Relatorios) sairam do menu e voltam
quando a tela existir.

## Catalogo comercial

O Backoffice deve permitir criar, editar, revisar, publicar, pausar e arquivar:

- produtos;
- planos;
- funcionalidades;
- precos;
- composicoes de planos;
- vouchers.

A publicacao da v1 pode ocorrer imediatamente, desde que haja confirmacao
explicita e auditoria. Itens incompletos, invalidos, pausados, arquivados ou
nao publicados nao podem aparecer no catalogo publico nem no checkout.

O administrador comercial pode criar e editar dados comerciais. A publicacao
final, pausa e arquivamento de itens publicados ficam sob responsabilidade do
superadministrador.

## Assinaturas

O Backoffice deve permitir consultar assinaturas, pagamentos, historico e
snapshots comerciais.

Acoes controladas permitidas na v1:

- pausar assinatura;
- reativar assinatura;
- cancelar assinatura;
- trocar plano;
- consultar historico e snapshot.

Upgrade deve valer imediatamente, apos confirmacao de cobranca proporcional
quando aplicavel. Downgrade e cancelamento devem ficar agendados para o fim da
vigencia.

Alteracoes de assinatura devem recalcular valores pelo catalogo publicado. A
edicao manual de valor final, ciclo, limites ou datas comerciais e uma excecao
exclusiva do superadministrador e exige motivo, diff completo e auditoria.

## Vouchers

O Backoffice deve administrar vouchers dos seguintes tipos iniciais:

- `trial_free`: assinatura gratuita conforme duracao definida;
- `percentage`: desconto percentual;
- `fixed`: desconto em valor fixo;
- `commercial_credit`: credito comercial aplicado conforme regra do voucher.

Vouchers podem ser criados, editados, pausados, arquivados e consultados no
Backoffice. A operacao deve preservar regras de beneficio, validade, limites,
uso por empresa e snapshot do resgate.

O administrador comercial cria e edita vouchers. Pausar, reativar, arquivar e
excluir voucher cabem so ao superadministrador. A exclusao so e aceita para
voucher sem resgate e sem reserva de checkout; nos demais casos, o voucher deve
ser pausado ou arquivado.

Um voucher pode ter um código único compartilhado, com limite total e limite
por empresa, ou um lote de códigos individuais, em que cada código vale uma vez
e cada empresa usa no máximo um código do lote (REI-798). Gerar, ativar,
descartar e revogar lote ou código cabem só ao superadministrador; listar os
lotes, baixar o relatório de situação e consultar um código exato exigem
`platform.vouchers.manage`. O arquivo com os códigos é baixado uma única vez,
na própria tela, e o lote só aceita resgates depois que a pessoa confirma que
salvou o arquivo. Regras e rotas em
[docs/08-commercial/vouchers.md](../08-commercial/vouchers.md#lote-de-códigos-individuais).

## Empresas e clientes

A v1 permite gestao comercial da empresa cliente, o cadastro assistido do
responsavel e o suporte descrito em [Suporte a clientes](#suporte-a-clientes).

Podem ser tratados no Backoffice:

- plano contratado;
- ciclo comercial;
- valor final;
- limites contratados;
- voucher aplicado;
- datas comerciais;
- observacoes internas;
- status comercial da assinatura.

Fora da gestao comercial, a edicao da empresa tambem corrige razao social,
nome, CPF e e-mail do responsavel, conforme [Cadastro assistido de
empresas](#cadastro-assistido-de-empresas). Senha e credencial do cliente so
mudam pelos fluxos de redefinicao assistida.

## Hoje

A pagina inicial (`/backoffice/painel`) responde o que precisa de decisao agora:

| Parte | Conteudo |
| --- | --- |
| Precisa de decisao | Atrasos, reembolsos e divergencias da cobranca; unidades do Law sem atualizacao; pedidos de recuperacao do segundo fator e chamados abertos. Vem primeiro o que passou do prazo, depois o prazo mais curto e, sem prazo, o mais antigo. |
| Numeros | Receita recorrente e quanto dela veio de assinaturas novas no mes, assinaturas ativas, valor em atraso e unidades ligadas ao Law. |
| Proximos sete dias | Renovacoes de assinatura, vouchers que expiram e convites sem aceite. |
| Situacao dos servicos | O mesmo resumo da pagina Saude. |

Reembolso, divergencia e chamado nao tem prazo registrado e aparecem sem prazo.
Pagamento pendente fica fora da lista, porque espera o cliente; ele continua na
fila de Cobranca. O historico das acoes fica na Trilha de auditoria. Cada parte
aparece somente para quem tem a permissao da lista correspondente.

Os numeros financeiros saem dos registros internos de assinaturas, que a
conciliacao confere com o Mercado Pago.

As filas, alertas, notificacoes imediatas, rotinas operacionais e incidentes
criticos do Backoffice estao definidos em [Monitoramento, suporte e operacao
do Backoffice](../09-operations/backoffice-monitoring-and-support.md).

O modelo alvo de tabelas, status, relacionamentos, retencao e snapshots esta
definido em [Modelo de dados do Backoffice e Billing](../06-data/backoffice-and-billing-data-model.md).

## Billing e Mercado Pago

Mercado Pago e o fornecedor definido para pagamentos e recorrencia na v1.

As regras de checkout, recorrencia, inadimplencia, reembolso e conciliacao
estao definidas em [Billing e conciliacao com Mercado Pago](../08-commercial/billing-and-reconciliation.md).

Quando houver divergencia entre status interno e status retornado pelo Mercado
Pago, o gateway e a referencia prevalente para pagamento e recorrencia, mas o
ajuste interno exige alerta e revisao manual. Apenas superadministrador pode
aplicar correcao, registrando estado anterior, estado do gateway, decisao,
motivo, operador e auditoria.

## Auditoria

Toda acao sensivel do Backoffice deve gerar auditoria detalhada.

Cada evento deve registrar, no minimo:

- operador;
- data e hora;
- entidade afetada;
- acao executada;
- motivo, quando aplicavel;
- valores antes e depois;
- metadados minimos para investigacao.

Motivo e obrigatorio nas acoes que afetem cliente, cobranca ou disponibilidade
publica.

O superadministrador ve auditoria completa. O administrador comercial ve apenas
eventos dos itens comerciais que pode operar.

A retencao dos eventos de auditoria do Backoffice e de 180 dias. Depois desse
periodo, snapshots essenciais devem preservar assinatura, resgate de voucher,
plano, preco e condicao aplicada.

## Evolucao prevista

Depois da v1, o Backoffice pode evoluir para:

- correcao cadastral com validacao documental;
- emissao fiscal;
- filas de revisao e aprovacao em duas pessoas;
- agendamento de publicacao;
- relatorios financeiros avancados;
- integracoes adicionais de billing;
- monitoramento operacional por produto alem da rotina inicial do Backoffice.

Cada evolucao deve atualizar requisitos, seguranca, dados, operacao e regras
comerciais correspondentes.
