# Botões por tipo de ação

Grupos, visual "vidro e neon" e ênfase aprovados por Jorge em 23/12/2026 (REI-930).

O botão declara **o que faz**, não a cor: `<Button action="edit">`. A ação define o grupo, e o grupo define a cor. O ícone é sempre o mesmo para a mesma ação. Em `<a>`, `<Link>` e `<button>` nativos, escreva `fs-btn act-edit`.

| Grupo | Ações | Uso | Cor |
|---|---|---|---|
| Cadastrar | `create`, `advance` | cria algo novo; leva ao próximo passo (Entrar, Continuar) | roxo do neon, vidro cheio |
| Confirmar | `confirm` | salva, aprova, conclui, dá baixa | verde, vidro cheio |
| Excluir | `delete`, `delete-final` | apaga ou remove; `delete-final` só na janela de confirmação | vermelho |
| Interromper | `interrupt` | arquiva, suspende, revoga, encerra | âmbar |
| Consultar | `open`, `edit`, `export`, `retry`, `mark`, `add` | abre, edita, exporta, tenta de novo, marca, acrescenta um item ao formulário | roxo claro |
| Voltar | `back`, `cancel`, `step` | sai sem gravar; `step` é ajuste ou paginação, sem ícone | cinza |
| Limpar | `clear` | desfaz filtro ou seleção | só texto |

## Regras

- **Neon discreto em repouso:** contorno fino, sem brilho. Ele acende com o mouse, o toque, o foco ou o menu aberto. Voltar e Limpar nunca brilham.
- **Destaque:** vidro cheio só em Cadastrar e Confirmar. Dentro de um formulário que já tem Salvar, o acréscimo usa `add`, não `create`.
- **Janelas:** Cancelar à esquerda, ação principal à direita; Excluir, quando existe, isolado no canto esquerdo.
- **Tamanho:** 36 px; `small` (30 px, 36 px no celular) em linhas de tabela e listas.
- **Fora da regra:** abas, menus e seus itens, seletores, calendário, menu lateral e botões só de ícone (`Button` sem `action`, com `aria-label`).

As cores ficam em `apps/law-web/app/buttons.css` e os ícones em `apps/law-web/app/button-icons/`. Do Fokus Styles vem só a base do botão (`app/_fs-button.scss`). O teste `apps/law-web/app/buttons.test.ts` recusa botão com texto sem ação.
