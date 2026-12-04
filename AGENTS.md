# Orientação para agentes

Siga `docs/engineering/engineering-practices.md`.

Regra de branches: toda branch criada deve, após o merge do PR ou o deploy, ser removida ou integrada a `develop` ou `main`, conforme o caso. Encerrar o trabalho sem arquivos a commitar, sem branches abandonadas e sem sobras de teste no Docker. Conferir com `npm run clean:env` (apenas relata).
