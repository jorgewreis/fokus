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

## Gates ainda sem evidência suficiente

- **REI-533 — escala de sigilo:** o PRD descreve os graus, mas a própria issue exige anexar a norma de referência. O mecanismo atual restringe graus altos ao criador do processo; ele ainda não implementa inclusão individual. Não liberar dados reais com essa lacuna.
- **REI-534 — ambiente:** o suporte do host a Node foi observado. Ainda não há evidência de ambiente/banco/variáveis e processo Law separados e restauráveis no host, nem a autorização institucional anexada com escopo para produto, hospedagem e mensageiros.
- **REI-535 — vínculo de identidade:** o fluxo OIDC com MFA está especificado, mas não há fonte confiável nem identificador aprovado que associe cada identidade OIDC ao usuário correspondente do legado. Não copiar senhas nem inferir associação a partir de nome ou e-mail.
- **REI-542 — administração de perfis (M3):** segue planejada e depende da referência visual de M3 (REI-540). A autorização de backend já existente não substitui a interface e governança descritas pela issue.

Esses itens pertencem aos marcos e subissues da REI-499. Este registro não encerra esses gates, não autoriza dados reais, migração, publicação ou mudanças no legado. A issue agrupadora deve permanecer em andamento até as dependências pertinentes terem critérios e evidências próprios satisfeitos.
