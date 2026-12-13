# Inventário público do portfólio

**Escopo:** visão de alto nível dos produtos e fontes documentais, não inventário operacional. Verificado em 2026-11-23 por leitura de documentação e metadados públicos. Não inclui dados de infraestrutura privada, worktrees, hosts, identificadores de serviços, credenciais ou links de backlog interno.

| Produto | Fonte pública ou situação descrita | Limite conhecido | Próxima prova necessária |
| --- | --- | --- | --- |
| Fokus (repositório central) | [jorgewreis/fokus](https://github.com/jorgewreis/fokus) é a fonte central pretendida para documentação e os produtos comerciais. | A existência de código não prova que ele esteja em uso ou publicado. | Revisar documentos e código no SHA atual antes de integrar ou liberar cada produto. |
| Fokus Cloud | [jorgewreis/fokus-cloud](https://github.com/jorgewreis/fokus-cloud) contém a plataforma, portal e serviços compartilhados descritos no código e na documentação. | A regra aprovada limita a sessão de suporte a contexto comercial e identidade mínima/espaço-alvo; outros espaços e conteúdo operacional permanecem vedados. O PR #137 implementa a regra, mas segue sem merge; aprovação do requisito e do código proposto não comprovam proteção em produção. | No SHA `0afd05f`, teste sintético verifica resposta exata, isolamento do alvo e bloqueio quando membership perde validade; PlatformSecurityTest 29 testes/194 assertions, Pint e diff-check passaram. Os oito workflows associados ao PR passaram, com duas repetições após erros HTTP 504 de dependências; o job de publicação foi ignorado. Runtime/produção e fluxo browser integrado não foram verificados. |
| Admin | A documentação e o código observado situam o backoffice administrativo junto à plataforma Cloud. | Fronteira lógica observada não decide se Admin terá aplicação ou release independente. No branch proposto do PR #137, APIs administrativas são negadas durante suporte; o estado não foi integrado nem confirmado em runtime. | Registrar decisão de domínio, acesso, operação e release em ADR; comprovar por testes que cada rota operacional segue negada durante suporte. |
| Law Advocacia | A documentação do Cloud descreve módulos jurídicos comerciais e integração futura ao portal. | Estado de homologação, aplicação de referência e fluxo comercial precisam ser reconciliados. | Demonstrar o fluxo do piloto com permissões e dados sintéticos antes da integração. |
| Lead | Há documentação de produto e interfaces descritas junto ao Cloud, além de especificação em repositório privado. | Fonte canônica, migrations executáveis, runtime e fluxo de lead individual ainda precisam de confirmação. | Demonstrar cadastro e acompanhamento individual com fixtures sintéticas; integrar ao portal somente após os gates do piloto Law. |
| Styles | [jorgewreis/fokus-styles](https://github.com/jorgewreis/fokus-styles) é a fonte visual existente, com pacote público próprio. | Publicação do pacote não prova incorporação ou compatibilidade de produção no repositório central. | Revisar a importação e os contratos de consumo antes da integração. |
| Jarvis | Produto associado a repositório privado próprio. | Esta cópia pública não descreve runtime, dados, agentes ou autonomia internos. | Inventariar e aprovar interfaces, isolamento e limites antes de qualquer integração. |
| Law on demand — 1ª Vara | A aplicação institucional ainda aparece em `apps/law/` neste repositório. A reconciliação técnica compara a árvore Laravel sintética com as linhas institucionais descritas nas fontes privadas. | O estado desejado aprovado é mantê-la fora do repositório central. Seu destino canônico e a revisão que atende usuários ainda não estão confirmados; nenhuma transferência de histórico foi ensaiada. | Seguir [reconciliação de origem e destino](../architecture/law-on-demand-repository-reconciliation.md); confirmar origem, destino compatível, consumidores, histórico, dependências e reversão antes de qualquer movimento. |

## Snapshot de fontes públicas · 2026-11-23

Leitura somente de metadados, README e arquivos declarativos nas branches padrão; não inclui execução de código, dados, serviços ou ambientes:

| Fonte | Revisão observada | Evidência documental/código | Lacuna que impede conclusão |
| --- | --- | --- | --- |
| [Repositório central](https://github.com/jorgewreis/fokus/tree/010ff6087c355c2cd6abdf86733636717d91291f) | `main` · `010ff608` | A raiz contém `apps/` e `docs/`; o README navega para `apps/law/` e identifica o produto como Fokus Law. | O README aponta para o PRD da 1ª Vara. Esta revisão antecede o PR #31 e não materializa a fronteira aprovada de exclusão. |
| [Fokus Cloud](https://github.com/jorgewreis/fokus-cloud/tree/5a34b4dcf0caf256126b4495f43c981bf3cc609d) | `main` · `5a34b4d` | A raiz contém uma aplicação Laravel, rotas, documentação e testes. O README descreve a reconstrução como não homologada e não publicada. O [lockfile](https://github.com/jorgewreis/fokus-cloud/blob/5a34b4dcf0caf256126b4495f43c981bf3cc609d/package-lock.json#L1573) fixa `fokus-styles` 2.7.0. | Código e declarações do README não identificam a revisão efetivamente servida; outras afirmações do site/README precisam de reconciliação. A dependência 2.7.0 no repositório não comprova a versão/artefato servido. |
| [Fokus Styles](https://github.com/jorgewreis/fokus-styles/tree/9f34bdbe6fa41ee29dc6edc36d9452b82d2e7ac2) | `main` · `9f34bdb` | `package.json` declara `3.0.0`; o README ainda declara status `2.7.0` e versão 3.0.0 “em preparação”. Consulta ao npm em 23/11/2026 confirma `latest` 3.0.0, publicada em 22/11/2026. O PR [jorgewreis/fokus#30](https://github.com/jorgewreis/fokus/pull/30) propõe importar essa revisão no monorepo, permanece Draft e não altera o consumidor Cloud. | Prova isolada: com todas as dependências do lockfile (Vite 8.2.4), Cloud SHA `5a34b4d` passou `styles:sync` e `npm run build` com 2.7.0 e com tarball local `3.0.0` construído do commit PR #30 `3e5ff74` após `npm run build` do Styles. SHA-512 do tarball: `A190118D939061E1FF27135D6CB2267612BF2D916BD12D3C0803F8750D0B17954484E592C02346F37CD365FB32458AA3C65E24A004F30BB9FA59E82F0E97F53F` (artefato integral temporário). Registry sem `gitHead`: não se prova equivalência com o tarball publicado. O teste de contraste passou nas duas versões. Snapshot visual de Assinaturas falhou com 2.7.0 no viewport desktop (11%) e com 3.0.0 no viewport tablet (22%); como não foram reproduzidos os mesmos viewports em ambos, não há conclusão de regressão nem aceite visual. Suíte ampla exploratória de 3.0.0: 236 aprovados/7 falhas sob 8 workers e dependências transitivas atualizadas; resultado não é comparável ao lockfile. Nenhuma versão foi alterada no Cloud oficial nem publicada/implantada. |

O snapshot não altera a decisão de portfólio. O PR #31 está aberto em Draft; por isso, `main` ainda não contém a correção documental submetida sobre a fronteira do Law on demand. Há mais de uma linha privada relacionada à aplicação institucional nos registros consultados, mas nenhuma foi eleita aqui como canônica e nenhum destino de migração foi aprovado. Os detalhes internos ficam no Notion/Linear.

Para Lead e Jarvis, a conferência de repositórios privados confirma material documental e provas existentes, mas não é adequada para publicação de identificadores ou detalhes internos. Os registros privados vinculados no Notion/Linear devem sustentar a próxima revisão deste inventário; presença de documentação ou PoC não prova runtime ou prontidão.

### Comparação adicional de Styles no Cloud · 2026-11-23

No mesmo checkout isolado do Cloud `5a34b4d`, com o lockfile instalado, o cenário sintético de assinaturas foi executado com Styles 2.7.0 e com o tarball local 3.0.0 identificado acima. O mesmo navegador, fixtures e viewports (1440×900, 768×1024 e 375×812) foram usados em ambos; o fluxo, incluindo filtros, paginação e drawer, passou nas duas execuções. Seis capturas foram comparadas diretamente: desktop e drawer desktop/mobile tiveram zero pixels RGB diferentes; listagem tablet teve 1 pixel diferente, listagem mobile 9 e drawer tablet 3.262 de 786.432 pixels (0,41%), concentrados no fundo escurecido. Comparação bruta de pixels não determina causa nem aprova a interface inteira. Faltam inspeção e cobertura representativa dos demais fluxos, acessibilidade e proveniência do pacote publicado; não há mudança de dependência ou release.

## Critério de leitura

- “Descrito” significa que uma fonte documental afirma a capacidade; não prova implementação.
- “Presente no código” significa somente que arquivos ou rotas existem em uma revisão identificada; não prova que foram executados, aceitos ou publicados.
- “Publicado” requer evidência do artefato/revisão servida e do fluxo correspondente; não inferir a partir de branch, pacote ou workflow configurado.
- O inventário interno detalhado e os registros de trabalho ficam nos espaços privados do projeto. Atualizar esta visão pública somente quando houver evidência verificável e apropriada para publicação.

## Atualização documental · 12/12/2026

**Método e limites.** Resume a diferença desde o snapshot de 23/11/2026. A base é o registro privado do inventário, atualizado em 12/12/2026, que cita leitura da branch `develop` deste repositório em 10/12/2026 (revisão `e5aa32b8`) e registros de trabalho até 12/12/2026. Esta atualização não repetiu a leitura do código: nenhum código foi executado, nenhum banco foi consultado e nenhum segredo foi lido. Presença de código ou configuração não prova implantação, uso efetivo nem isolamento. Detalhes de infraestrutura (hosts, portas, bancos, credenciais) e identificadores de backlog permanecem nos registros privados, conforme o escopo deste documento.

### Estrutura das fontes

- **Cloud:** passou a residir em `apps/cloud` neste repositório, e o repositório `jorgewreis/fokus-cloud` foi arquivado. O PR #137, registrado em 23/11 como não integrado, foi incorporado. Isso supera a linha "Fokus Cloud" da tabela principal e o snapshot de 23/11, mantidos acima como registro histórico.
- **Styles:** o código aparece em `packages/styles`, mas o consumo observado é o do pacote npm `3.0.0`, fora dos workspaces.
- **Pacotes internos:** o monorepo mantém `auth`, `contracts`, `ui` e `config`. O `@fokus/auth` é importado por `law-web` e `law-api` sem estar declarado nos respectivos `package.json`; é uma lacuna de manifesto a corrigir ou justificar.

### Dependências não inventariadas até 23/11

- O Cloud atua como emissor OIDC e de MFA para o módulo da Vara.
- Existe um ambiente Cloud de desenvolvimento, servido a partir do código de `develop`, com envio de e-mail por SMTP do provedor de hospedagem.
- O módulo da Vara em desenvolvimento é exibido em iframe no site da Vara, roda em Node sob gerenciador de processos e usa um banco MySQL de desenvolvimento que compartilha servidor com o banco do site da Vara.
- O GitHub mantém os ambientes `production` e `law-dev`.
- Na Cloudflare, há uma regra de WAF e uma credencial de CI para limpeza de cache. O workflow de backup depende de um segredo gerenciado no GitHub.
- O Cloud está configurado para PostgreSQL (Lead e métricas do Lead), Mercado Pago, DataJud, DJEN, GA4, armazenamento S3 e Redis. O uso efetivo de cada integração em produção não foi verificado.

### Versão publicada

A produção continua servindo uma revisão anterior à `main` e à `develop`. A correção de suporte mais recente (PR #385) está apenas em `develop`, desde 10/12/2026. "Publicado" segue exigindo evidência do artefato servido, conforme o "Critério de leitura" acima.

### Relação com a homologação da governança

Com o escopo dividido confirmado em 12/12/2026, os itens operacionais e institucionais seguem em registro privado, fora deste inventário e do aceite da governança de trabalho: inventário sanitizado de contêineres e exposição de serviços, publicação da `main`, sessão de suporte real em homologação, política de retenção e recuperação, e identidade institucional com base legal para dados reais (LGPD).
