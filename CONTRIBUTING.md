# Contribuição e fluxo de desenvolvimento — Fokus

## Modelo de branches

Decisão do Jorge em 14/12/2026 (REI-795): o monorepo tem duas branches permanentes.

- `develop` é a branch de integração e a padrão do repositório. Toda branch de trabalho sai dela, todo PR volta para ela, e é ela que alimenta o ambiente DEV.
- `main` recebe só o que vai para produção. O push na `main` que altera `apps/cloud` dispara o deploy de produção do Cloud, então só acontece com o ok explícito do Jorge.

Desenvolvimento ocorre em branches curtas derivadas da `develop`.

Padrões:
- `feature/REI-123-descricao` — novas funcionalidades;
- `fix/REI-123-descricao` — correções;
- `refactor/REI-123-descricao` — refatorações;
- `chore/REI-123-descricao` — manutenção e infraestrutura;
- `hotfix/REI-123-descricao` — correção urgente.

O identificador `REI-123` é ilustrativo; usar o identificador real do Linear. A branch `setup/fokus-2027-governance` precede a padronização e existe exclusivamente para preparar a estrutura inicial.

## Fluxo
1. Consultar no Linear a tarefa oficial, verificar escopo, autorização, dependências, critérios de aceite, responsável e checkpoint.
2. Criar branch temporária a partir da `develop`; realizar alterações e testes pertinentes.
3. Registrar commits e fazer push; abrir PR para a `develop`, em rascunho, com vínculo à tarefa, riscos, evidências e impacto nos produtos.
4. Executar no máximo **cinco verificações formais pré-merge consolidadas**, mantendo cobertura adequada: (a) branch/escopo; (b) testes e checks; (c) segurança/dependências; (d) impacto/compatibilidade; (e) proteções e autorização.
5. Revisar e integrar somente após controles FEKS aplicáveis e aprovação exigida. A `develop` exige PR e o check `all-checks` verde, que só passa quando todos os demais checks do PR terminam sem falha; o administrador pode contornar numa emergência. Preferir squash merge quando adequado; apagar branch temporária após merge concluído.

## Testes ponta a ponta
Para rodar a suíte e2e do Fokus Law, use `npm run test:e2e:ci`. O build do front precisa das variáveis de teste; o passo a passo está em `docs/testing/e2e.md`.

## Versionamento e implantação
- SemVer por produto e biblioteca, com tags distintas como `lead/v1.0.0`, `law/v1.0.0`, `varacrime/v0.1.0`.
- O merge em `develop` não publica nada: o DEV é atualizado por workflow manual (Law) ou pelo script de instalação do Cloud DEV.
- O push na `main` que altera `apps/cloud` **dispara o deploy de produção do Cloud** (`cloud-deploy.yml`). Law vai para produção só por `law-prod-deploy.yml`, manual e com confirmação.
- CI pode ser disparado por PR; publicação exige pipeline próprio, gates de environment, autorização válida, backup, monitoramento e estratégia de recuperação.
- Além de `develop` e `main`, os ambientes não exigem branches permanentes.
- Não utilizar chaves de API pagas, serviços adicionais pagos ou ações com custo sem autorização.
- Não inserir dados de processos reais, credenciais, tokens ou segredos no repositório.

## Proteções no GitHub
O ruleset `Protect` vale para a branch padrão (`develop`): impede exclusão e push forçado, exige PR e exige o check `all-checks` (workflow `pr-gate.yml`). Quando um check falho é reexecutado e passa, reexecute também o `all-checks`. O arquivo `.github/CODEOWNERS` indica o responsável por cada área.
