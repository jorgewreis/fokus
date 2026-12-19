# Protocolo de validação cross-browser e acessibilidade

**Estado:** protocolo reutilizável; nenhuma execução, conformidade ou compatibilidade é declarada.
**Situação vigente:** revisada em 15/12/2026 contra a `develop` no commit `2d5aded4` (REI-831). O piloto da 1ª Vara Crime de Ilhéus é o Fokus Law em `apps/law-web` e `apps/law-api`; o caminho sintético para executar os fluxos está em [README.md](../../README.md#fokus-law-piloto-da-1ª-vara-crime-de-ilhéus) ("Subir local" e "Rodar os testes") e em [deploy/law-dev/README.md](../../deploy/law-dev/README.md). As decisões históricas ficam nos ADRs, sem reescrita.
**Fontes:** [PRD canônico](https://app.notion.com/p/41b6af4c510981e0b980eff10759823a), §§8.1 e 9; [REI-205](https://linear.app/reis-developer/issue/REI-205); [REI-221](https://linear.app/reis-developer/issue/REI-221).

## 1. Plataformas exigidas

Em cada execução, registre as versões estáveis observadas naquele dia; não fixe versões neste protocolo.

| Plataforma | Navegador/dispositivo |
|---|---|
| Desktop | Chrome em computador |
| Desktop | Edge em computador |
| Mobile | Chrome em Android |
| Mobile | Safari em iPhone |

## 2. Fluxos críticos e evidências

Execute cada fluxo em todas as combinações acima, registrando separado o resultado automatizado e a revisão manual:

| Fluxo | Casos mínimos |
|---|---|
| Login e TOTP | Campos e erros de autenticação, navegação por teclado e leitura/estado dos controles. Não usar dados ou segredos reais. |
| Pessoa → Processo | Estados vazios, sucesso, validação, duplicidade acessível, vínculo tipado, falha de CEP e negação sem revelar registro fora do escopo. |
| Consulta de auditoria | Consulta autorizada, resultado vazio, resultado disponível e negação de acesso sem ampliar exposição. Usar apenas dados sintéticos. |
| Processos e Setores | Lista do acervo, novo processo, painel de detalhe não modal (troca de processo com a lista, Tab, Escape e foco de volta ao gatilho), movimentação entre Gabinete e Cartório e sigilo graus 2 a 5. |
| Tarefas | Lista, quadro e calendário, mudança de etapa por teclado ("Mover para"), alocação, ações em lote e painel do item. |
| Gestão de Expedições | Lista de expedições (`/expedicoes`), nova expedição por modelo, colunas e densidade escolhidas, documento emitido e destinatário. As rotas e os testes e2e (`expedition-view`, `new-expedition`, `expedition-options`) já existem. |
| Central e Painel geral | Indicadores, prazos e pendências, personalização dos cartões sem arraste (posição e tamanho por menu), travas da chefia e recuperação quando a preferência não carrega. |

Para cada fluxo:

- **Automação:** executar verificações automatizadas pertinentes à interface e anexar relatório, ambiente e commit. Falha ou execução ausente fica explícita.
- **Teclado e leitor de tela:** revisão manual com tecnologia assistiva registrada; percorrer controles, rótulo/função/estado, foco e mensagens. Anotar passos e resultado.
- **Janelas modais:** toda janela sobre a página é o `Dialog` de `@fokus/ui`, um `<dialog>` nativo aberto com `showModal` (desde 14/12/2026, no lugar do antigo `ModalDialog`). Ele leva o foco para dentro ao abrir, deixa a página atrás inerte, pede para fechar com Escape (o pai decide, com `canDismiss`), prende o Tab (o `<dialog>` sozinho deixaria o foco ir para a barra do navegador) e devolve o foco ao gatilho; `aria-modal="true"` vem junto. `dismissOnBackdrop` fecha com clique no fundo; `modal={false}` é só para o card do processo, que deixa clicar na lista atrás para trocar de processo. Confirmações usam `useConfirm` e avisos usam `useToast`, também de `@fokus/ui`. Não reimplemente isso por tela. Janela nova ganha um teste e2e com `expectModalKeyboard` (`apps/law-web/e2e/modal.ts`). Menus flutuantes devolvem o foco ao botão do menu ao ativar um item, de onde a janela o devolve ao fechar.
- **Estados de tela e erros de campo:** sem permissão, falha ao carregar, sessão ausente e nada encontrado usam o `StateCard` de `@fokus/ui` (desde 14/12/2026). O `tone` escolhe o anúncio: `status` (padrão) para o que só informa, `alert` para a falha que pede ação e `plain` para o que não precisa ser anunciado. Carregamento usa `LoadingState`, e o indicador circular é o `Spinner`, decorativo, com o texto ao lado dizendo o que acontece. Nos formulários, o campo é o `Field` de `@fokus/ui`: o rótulo aponta o controle por `htmlFor`, então o nome do campo é só o rótulo, e a ajuda (`hint`) e o erro (`error`) entram por `aria-describedby` (antes ficavam dentro do `<label>` e o leitor de tela lia "CPF Informe o CPF." como nome). `announceError` anuncia o erro da validação que roda ao sair do campo. Formulários que já guardam os erros num objeto usam `fieldErrors(prefixo, erros)`, com a mesma ligação.
- **Tabelas de dados:** listas em tabela usam o `DataTable` de `@fokus/ui` (sobre o TanStack Table, desde 14/12/2026). Ele põe `scope="col"` em todo cabeçalho, `scope="row"` na coluna marcada com `rowHeader`, esconde colunas por `id` (`hidden`), desenha a linha de vazio (`empty`) e, com `scroll.label`, faz da caixa de rolagem uma região com nome que entra no Tab, para quem usa só o teclado rolar uma tabela mais larga que a tela. Coluna sem título visível (ações) usa `hiddenHeader`: o leitor de tela ainda lê o nome. A célula é desenhada chamando `cell` como função, não como componente, então campos dentro dela não perdem o foco quando a tela relê. As tabelas com grupos e linhas que se expandem (lista de tarefas, avisos, assinaturas, matriz de perfis) seguem com marcação própria.
- **Contraste:** alvo mínimo aprovado pelo PRD: **WCAG 2.2 AA**. Registrar ferramenta/método, componentes avaliados, valores, falhas e limitações. O protocolo não declara conformidade antecipada.
- **Browser/device:** testar o fluxo e os resultados no ambiente correspondente, sem inferir compatibilidade a partir de outra combinação ou somente da CI.

## 3. Modelo obrigatório de evidência

Preencher para cada combinação × fluxo:

```text
Data e horário:
Commit revisado:
Navegador e versão observados:
Sistema/dispositivo e versão:
Fluxo e passo:
Requisito/estado da fonte:
Automação executada e resultado/evidência:
Revisão manual de teclado e resultado:
Leitor de tela/tecnologia assistiva e resultado:
Contraste WCAG 2.2 AA: método, elementos e resultados:
Resultado geral: passou | falhou | não executado
Reprodução/evidência sintética:
Limitações/pontos pendentes:
Responsável pela execução:
```

Registre cada dimensão como passou, falhou ou não executado; não converta cobertura parcial em compatibilidade, conformidade ou homologação institucional. Não incluir dados pessoais ou segredos. Anexar os resultados à REI-205 para aceite.

## 4. Limites

Gestão de Expedições faz parte do piloto desde as rotas `/expedicoes` e entra na homologação (seção 2). Mensagens/copy e estados sem decisão aprovada permanecem pendentes. Este protocolo não é evidência de execução, implementação ou homologação.