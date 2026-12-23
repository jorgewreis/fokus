# Roteiro do aceite do piloto no Law DEV (REI-873)

**Quem testa:** só Jorge, trocando de perfil no cartão da pessoa, no alto do menu (decisão de 22/12/2026). **Onde:** <https://dev.ios1vcrime.com.br>, no computador. **Dados:** só fictícios.

Anote "ok" ou o defeito. Os passos podem ser feitos em dias diferentes. Se um perfil não aparecer na lista, anote como defeito e siga com os outros.

## No Chrome

| # | Perfil | Passo | Resultado esperado | Resultado |
|---|---|---|---|---|
| 1 | chefia | Entrar e abrir o Início | tela completa, com menu, barra e cartões alinhados | |
| 2 | chefia | Trocar para o tema escuro, mexer o mouse longe do menu e recarregar | o tema continua; o menu se move sem travar | |
| 3 | chefia | Cadastrar um processo com número CNJ fictício | aparece no Acervo | |
| 4 | chefia | Cadastrar uma pessoa fictícia e vincular ao processo | aparece na aba Pessoas do processo | |
| 5 | chefia | Criar uma expedição por modelo, nesse processo, com duas tarefas | a expedição e as duas tarefas aparecem na lista | |
| 6 | chefia | Escolher você como responsável por uma das tarefas | o nome aparece na tarefa | |
| 7 | servidor | Trocar de perfil e olhar o menu | sem Configuração em Expedições e sem Auditoria em Sistema | |
| 8 | servidor | Digitar `/sistema/auditoria` depois do endereço do Law | acesso negado, sem dados | |
| 9 | servidor | No Quadro, mover a sua tarefa para a etapa seguinte | a etapa muda e continua assim depois de recarregar | |
| 10 | servidor | Abrir os Avisos e marcar um como lido | a contagem diminui | |
| 11 | chefia | Voltar ao perfil e concluir as duas tarefas | a expedição aparece como concluída | |
| 12 | chefia | Abrir a Auditoria | as mudanças feitas acima estão registradas | |
| 13 | administrador | Abrir Sistema, Unidade e Assinatura | as telas abrem com os dados da unidade | |
| 14 | qualquer | Sair e entrar de novo | volta ao Law sem erro, e nada do que foi feito se perdeu | |

## No Edge

| # | Perfil | Passo | Resultado esperado | Resultado |
|---|---|---|---|---|
| 15 | chefia | Entrar, abrir Início, Tarefas e Acervo nos dois temas | igual ao Chrome | |
| 16 | qualquer | Usar só o teclado: Tab, Enter e Esc | dá para chegar a tudo, com o foco visível | |

## Decisão

| Campo | Registro |
|---|---|
| Resultado dos 16 passos | "Tudo ok", por declaração de Jorge; nenhum defeito relatado |
| Decisão de Jorge (continuar, corrigir e testar de novo, ou interromper) | Continuar |
| Data | 22/12/2026, 21:07 |

## O que este roteiro não cobre

- **Duas pessoas ao mesmo tempo:** com um só testador, não há prova manual de que uma pessoa deixa de ver o que é restrito à outra. Isso está coberto só por testes automáticos ([REI-874](https://linear.app/reis-developer/issue/REI-874)) e precisa de teste com outra conta antes de dados reais.
- **Leitor de tela:** fora do piloto por enquanto, por decisão de Jorge em 22/12/2026.
- **Celular:** Jorge testou no Chrome e no Safari em 22/12/2026, sem defeito relatado.
- **Produção e dados reais:** dependem do [checklist de entrada](../security/checklist-entrada-producao-law.md).
