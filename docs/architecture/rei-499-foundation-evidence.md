# REI-499 — evidências da fundação e gates pendentes

Este registro conecta os critérios da issue agrupadora às decisões e entregas já integradas. A arquitetura vigente é a do [ADR-0002](../adr/0002-fokus-vara-pilot-parallel-architecture.md); o [ADR-0001](../adr/0001-fokus-law-greenfield-stack-and-boundaries.md) permanece preservado como histórico do MVP Laravel. A fonte funcional é o [PRD FOKUS-VARA no Notion](https://app.notion.com/p/42a6af4c5109817f9e1ec9822189965e). O código permanece em `jorgewreis/fokus`, enquanto `primeiravaracrime-2026` continua em operação paralela.

## Critérios da issue agrupadora

| Critério | Evidência integrada |
| --- | --- |
| Entrega verificável, PR e validação proporcional | As entregas de isolamento, CI, autenticação, tenancy, autorização, catálogo de tarefas, expedições e etapas sequenciais foram feitas em PRs ligados às respectivas issues. A validação sintética de MySQL, tenancy, sigilo e auditoria está descrita em [law-api-security.md](../testing/law-api-security.md). |
| Contratos frontend/backend, autorização e segregação | Decisões de sessão e fronteiras estão em [REI-505](rei-505-identity-session-contract.md), [REI-506](rei-506-tenant-scope.md), nos contratos TypeScript compartilhados e em [authorization.ts](../../apps/law-api/src/authorization.ts). A API aplica o contexto da sessão à organização e unidade e verifica as permissões no servidor. |
| Dados sintéticos e proteção do legado | Os testes usam fixture sintética e MySQL descartável no Docker Desktop local. A configuração isolada está em [REI-504](rei-504-isolated-runtime.md); ela não publica serviços, acessa o banco institucional nem altera `apps/law/`, `apps/cloud/` ou o sistema legado. |
| Preservação de histórico e atualização de decisões | O ADR-0001 não foi apagado. O ADR-0002 registra a decisão que o supera somente quanto à arquitetura-alvo e à fronteira do repositório do piloto. O [limite do workspace](rei-503-workspace-boundaries.md) mantém explícita essa separação. |
| Expedições sem documentos judiciais | O modelo e a API registram processo, tarefas, prazos, estados, atribuições e trilha operacional. Não implementam geração, envio ou armazenamento de documentos judiciais. |

## Evidência de ambiente — verificação somente leitura, 04/12/2026

No host cadastrado no Gateway como `fokuscloud-vps`, foram encontrados Node.js `v24.22.3`, npm `11.19.1`, o executável PM2 e systemd `255`. Isso confirma que o host possui runtime e gerenciador de processos instalados; não confirma serviço Law ativo, processo persistente configurado, banco ou variáveis separados, backup/restauração no host, aprovação de deploy ou autorização institucional. Nenhuma configuração do host foi alterada.

O backup e a restauração MySQL foram exercitados com dados sintéticos no Docker Desktop do PC. O runner não usou o daemon do VPS e removeu seus recursos descartáveis ao final.

## Definições confirmadas pelo responsável pelo produto — 04/12/2026

- **REI-533:** a referência normativa indicada é o [Decreto Judiciário TJBA nº 218, de 20/03/2025, em texto compilado](https://www7.tjba.jus.br/secao/lerPublicacao.wsp?tmp.mostrarDiv=sim&tmp.id=39235&tmp.secao=9), com alterações listadas na própria publicação; o link também foi anexado à issue. O decreto trata dos níveis de sigilo no PJe do TJBA. Os graus 0–5 do Fokus continuam identificados como regra própria do produto. Jorge confirmou que uma inclusão no processo abrange todo o processo e as expedições e tarefas vinculadas.
- **REI-534:** Jorge informou que aprova o piloto, mas não há ato de autorização institucional anexado no sistema. A aprovação do responsável pelo produto registra uma decisão interna; ela não é autorização do Tribunal nem comprova permissão para tratar dados judiciais reais. O escopo técnico permanece sintético/local até essa documentação formal existir.
- **REI-535:** CPF foi escolhido como identificador de vínculo. Jorge confirmou que deve ser usada a coluna própria `users.cpf` do cadastro do Fokus Cloud. O OIDC agora emite esse valor normalizado como claim `cpf`, validado por dígitos; isso não afirma que a identidade civil foi verificada. O Fokus Law não grava o CPF na sessão nem cria vínculo automaticamente a partir dele. A associação a um cadastro legado ainda exige ação autorizada e auditada. Não copiar senhas nem inferir identidade por nome ou e-mail.
- **REI-540/542:** a direção visual solicitada é fundo branco, com padrões de interação inspirados em Linear, Jira e GitHub. Foi criada uma prévia navegável em `/settings/permissions`, com dados fictícios e sem persistência. Jorge aprovou a imagem de referência em 04/12/2026; a aprovação foi registrada na REI-540.

## Gates ainda sem evidência suficiente

- **REI-533 — sigilo:** o modelo de inclusão por processo, sua propagação e auditoria estão implementados neste branch, aguardando revisão e integração. Acesso direto ao banco e evidência de autorização institucional continuam sem documentação. Não liberar dados reais.
- **REI-534 — ambiente:** o suporte do host a Node foi observado. Ainda não há evidência de ambiente/banco/variáveis e processo Law separados e restauráveis no host, nem autorização institucional anexada com escopo para produto, hospedagem e mensageiros. A aprovação interna registrada não substitui esse ato.
- **REI-535 — vínculo de identidade:** a origem definida é `users.cpf` do Fokus Cloud; o claim `cpf` foi implementado sem rotulá-lo como verificação civil. O vínculo persistente de cada conta a um cadastro legado continua pendente de uma ação autorizada e auditada. O CPF não é persistido na sessão e não deve ser incluído em logs ou auditoria.
- **REI-540/542 — protótipo e administração de perfis (M3):** a prévia navegável recebeu aprovação visual e está sujeita à revisão por PR. Ela ainda não altera perfis ou permissões no servidor. A autorização de backend já existente não substitui a interface e governança descritas pela issue.

Esses itens pertencem aos marcos e subissues da REI-499. Este registro não encerra esses gates, não autoriza dados reais, migração, publicação ou mudanças no legado. A issue agrupadora deve permanecer em andamento até as dependências pertinentes terem critérios e evidências próprios satisfeitos.
