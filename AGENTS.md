# Orientação para agentes

Siga `docs/engineering/engineering-practices.md`.

Regra de branches: toda branch criada deve, após o merge do PR ou o deploy, ser removida ou integrada a `develop` ou `main`, conforme o caso. Encerrar o trabalho sem arquivos a commitar, sem branches abandonadas e sem sobras de teste no Docker. Conferir com `npm run clean:env` (apenas relata).

## Contexto mínimo com fokus-rag (REI-847)

Antes de abrir muitos arquivos do monorepo, recupere só o necessário com `fokus ask "<pergunta>"`, executado na raiz. A CLI vem do repositório privado `jorgewreis/fokus-rag` (clonar e `pip install -e .`). Como este repositório é público, o estado aprendido não fica aqui: use `FOKUS_DIR=<clone do fokus-rag>/state/fokus`. Ao concluir a tarefa, registre `fokus feedback` (ou `--all-useful`) e, para problemas resolvidos e verificados, `fokus solved "<problema>" --answer "<solução>"`; faça o commit e o push de `state/` no fokus-rag, nunca neste repositório. Não grave segredos, dados pessoais nem informação processual sigilosa nas soluções. O fokus-rag não dispensa a leitura integral do arquivo que será editado.
