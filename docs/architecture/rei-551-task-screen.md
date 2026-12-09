# REI-551: tela de listagem de tarefas

`/tasks` é a área "Gestão de Expedições" (`/` redireciona para ela). Lê somente a API descrita
em [rei-551-task-listing.md](rei-551-task-listing.md); respostas sintéticas existem apenas nos
testes Playwright.

## Comportamento

- Linhas e grupos vêm paginados do servidor. TanStack Table cuida de ordem, visibilidade e
  seleção das colunas.
- Grupos com tarefa vencida e o de avulsas começam abertos. Com busca ou filtro, todos abrem.
- Seleção e grupos abertos valem para uma consulta; mudar filtro ou página recomeça.
- Seleção, CNJ e título não podem ser ocultados. A coluna de seleção fica sempre em primeiro.
  Ordem, visibilidade, densidade e tema são salvos por usuário na unidade. A largura da lista
  (padrão ou ampla) fica só no navegador e não acompanha filtros.
- Em lote há "Atribuir responsável" (`work.assign`) e "Mover de etapa" (`work.update`), com uma
  chamada por tarefa para manter a auditoria. As que falham continuam selecionadas e aparecem
  no relatório com o motivo. Enquanto um lote roda, seleção, filtros e paginação ficam
  travados; as ações e a paginação também esperam a releitura da lista.
- Ao voltar à aba, a consulta é refeita e as linhas novas ou com outro `updatedAt` são marcadas.
  Se a API recusar o acesso, as linhas anteriores são descartadas.

## Fora desta entrega

Aguardando confirmação (REI-519), nova expedição e nova tarefa (REI-552/553), prazo em lote
(REI-526/521), rótulos, Quadro e Calendário (REI-525/537) e o item no menu do sistema legado
(REI-556). O cabeçalho do grupo usa o título da determinação e a data de criação, porque não
há numeração de expedição.
