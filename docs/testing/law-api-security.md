# Law API: teste isolado de segurança

`npm run test:law-api:integration` inicia um MySQL 8.4 descartável para validar as migrations da API, o ciclo de expedição, a negação por perfil, o escopo de unidade, os graus de sigilo e os eventos de auditoria. A fixture contém somente identidades, unidades, processos e tarefas sintéticos.

O runner gera senhas em memória, usa projeto, rede e volume Docker exclusivos por execução e registra os IDs e labels no manifesto local da execução. Ele aplica migrations e fixtures, executa Vitest, exporta um backup, restaura em um banco vazio, confere as linhas restauradas e encerra apenas os recursos com o label desta execução. Logs, dump sintético e hashes ficam fora do Git em `$RUNNER_TEMP/fokus-law-test-runs/` (ou `/tmp/fokus-law-test-runs/`).

O runner usa sempre o daemon Docker local: o socket Unix no Linux e o pipe nomeado do Docker Desktop quando executado pelo Git Bash no Windows. No Windows, `bash` no PATH precisa ser o do Git, não o do WSL.

O ambiente não se conecta ao MySQL de desenvolvimento, ao banco do Fokus Cloud ou ao servidor da Vara. A aprovação de infraestrutura, o ensaio no host alvo e qualquer autorização para dados reais continuam na REI-534; esta suite não substitui essas validações.
