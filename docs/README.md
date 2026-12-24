# Documentação técnica e governança — Fokus 2027

Este diretório reúne a documentação **versionada** da plataforma e de seus produtos. O registro institucional de decisões fica no Notion; o Linear é a fonte oficial para tarefas e prazos.

## Referências
- [Plano Diretor no Notion](https://app.notion.com/p/41b6af4c51098104bb34f5c85fbed40e)
- [Workspace Linear](https://linear.app/reis-developer)
- [Repositório legado foco da auditoria](https://github.com/jorgewreis/fokus-cloud)

## Critérios de transição
1. Preservar código, bancos, histórico, automações e ambientes existentes.
2. Inventariar dependências antes de migrar aplicações.
3. Não copiar credenciais, dados pessoais ou segredos para este repositório.
4. Tratar a 1ª Vara Crime de Ilhéus como P0, meta de MVP 31/01/2027.
5. Aceitar implantação da governança apenas quando não houver pendências no escopo definido.
6. Não automatizar merge/deploy sem gates FEKS e autorização válida.

## Índice

### Produto (manuais por módulo do Law)
| Módulo | Manual | Roteiro de homologação |
|---|---|---|
| Expedições | [expedicoes-manual.md](product/expedicoes-manual.md) | [expedicoes-homologacao.md](testing/expedicoes-homologacao.md) |
| Processos | [processos-manual.md](product/processos-manual.md) | [processos-homologacao.md](testing/processos-homologacao.md) |
| Contatos | [contatos-manual.md](product/contatos-manual.md) | [contatos-homologacao.md](testing/contatos-homologacao.md) |
| Sistema | [sistema-manual.md](product/sistema-manual.md) | [sistema-homologacao.md](testing/sistema-homologacao.md) |

Também em `product/`: [matriz de estados pessoa–processo](product/matriz-estados-pessoa-processo.md) e [descoberta do portfólio](product/portfolio-discovery.md).

### Engenharia e testes
- [Práticas de engenharia](engineering/engineering-practices.md) (inclui a regra de migrações)
- [Testes ponta a ponta](testing/e2e.md) e [segurança do law-api](testing/law-api-security.md)
- [Convite e cadastro pelo Law (interface Law→Cloud)](engineering/law-cloud-convite-servico.md)
- [Publicação no ambiente de desenvolvimento: Contatos](engineering/contatos-publicacao-dev.md), [Sistema](engineering/sistema-publicacao-dev.md)

### Arquitetura, domínio e governança
[adr/](adr/), [architecture/](architecture/), [domain/](domain/), [security/](security/), [governance/](governance/), [quality/](quality/), [portfolio/](portfolio/), [ai/](ai/)

- [REI-166 — plano de separação Law↔Cloud](architecture/rei-166-separacao-law-cloud.md): inventário dos contextos Law, gates de extração, contratos, checkout, rollback e lacunas comprovadas.
