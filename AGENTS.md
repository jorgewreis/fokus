# Orientação para agentes

Siga `docs/engineering/engineering-practices.md`.

Regra de branches: toda branch criada deve, após o merge do PR ou o deploy, ser removida ou integrada a `develop` ou `main`, conforme o caso. Encerrar o trabalho sem arquivos a commitar, sem branches abandonadas e sem sobras de teste no Docker. Conferir com `npm run clean:env` (apenas relata).

## Contexto mínimo com fokus-rag (REI-847)

Antes de abrir muitos arquivos do monorepo, recupere só o necessário com `fokus ask "<pergunta>"`, executado na raiz. A CLI vem do repositório público `jorgewreis/fokus-rag` (clonar e `pip install -e .`). Se o `fokus` não estiver instalado, siga normalmente com busca por texto e leitura dos arquivos.

Como este repositório é público, o estado aprendido não fica aqui: use `FOKUS_DIR=<clone do fokus-rag>/state/fokus`. Ao concluir a tarefa, registre `fokus feedback` (ou `--all-useful`) e, para problemas resolvidos e verificados, `fokus solved "<problema>" --answer "<solução>"`; faça o commit e o push de `state/fokus/` no fokus-rag, nunca neste repositório. Não grave segredos, dados pessoais nem informação processual sigilosa nas perguntas ou nas soluções. O fokus-rag não dispensa a leitura integral do arquivo que será editado.

```bash
export FOKUS_DIR="<clone do fokus-rag>/state/fokus"
export FOKUS_SESSION="minha-sessao"   # mesmo valor no ask e no feedback
fokus ask "pergunta"
```

No PowerShell (Windows):

```powershell
$env:FOKUS_DIR = "<clone do fokus-rag>\state\fokus"
$env:FOKUS_SESSION = "minha-sessao"
fokus ask "pergunta"
```

Dicas práticas:

- Escreva consultas curtas com os termos técnicos e identificadores usados no código (em inglês quando o código está em inglês), em vez de perguntas longas.
- Trate o `fokus ask` como um atalho inicial, não como a única busca: se o contexto devolvido não trouxer o arquivo certo, continue com busca por texto (grep) e leitura dos arquivos.
- Defina `FOKUS_SESSION` com um identificador próprio da sua sessão; isso evita misturar a última consulta entre agentes ou sessões simultâneas.
