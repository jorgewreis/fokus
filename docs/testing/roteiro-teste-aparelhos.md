# Roteiro curto de teste nos aparelhos (REI-691)

Use **somente dados sintéticos**. Para cada aparelho, anote "ok" ou o defeito e anexe uma captura quando falhar. Cada falha vira uma issue. O protocolo completo e o modelo de evidência estão em `docs/quality/protocolo-validacao-cross-browser-acessibilidade.md`. A parte automatizada já feita está em `docs/quality/evidencias/2026-12-15-rei-691-automatizado.md`.

**Aparelhos:** Chrome e Edge no computador; Chrome no Android; Safari no iPhone. Registre versão do navegador e do sistema, data e o commit do DEV (rodapé ou `deploy/law-dev`).

**Atenção especial:** cookies de primeira parte dentro do iframe (Fokus Law embutido no site da Vara) e o redirecionamento de página inteira do login.

| # | Passo | Resultado esperado | Chrome PC | Edge PC | Chrome Android | Safari iPhone |
|---|---|---|---|---|---|---|
| 1 | Abrir o site da Vara e entrar com CPF e senha | segue para o 2º fator, sem página em branco | | | | |
| 2 | Informar o código TOTP | entra no Fokus Law dentro do site; a sessão se mantém ao recarregar | | | | |
| 3 | Sair e entrar de novo (retorno do login) | volta à tela de onde saiu, sem laço de redirecionamento | | | | |
| 4 | Tarefas: lista, quadro e calendário | as três visões abrem; "Mover para" muda a etapa | | | | |
| 5 | Nova tarefa e nova expedição por modelo | aparecem na lista; erro de campo é anunciado e legível | | | | |
| 6 | Acervo: abrir um processo, trocar de processo, Esc | o card abre e fecha; o foco volta ao gatilho | | | | |
| 7 | Avisos e Central: abrir um aviso e marcar como lido | a contagem muda | | | | |
| 8 | Perfis e permissões: trocar de perfil | o menu mostra só o que o perfil permite | | | | |
| 9 | Suporte da plataforma | abre sem erro | | | | |
| 10 | Girar o aparelho e dar zoom até 200% (400% no computador) | nada cortado nem com rolagem horizontal da página | | | | |
| 11 | Só teclado no computador (Tab, Shift+Tab, Esc, Enter) | todo controle é alcançável, com foco visível | | | | |
| 12 | VoiceOver (iPhone) ou TalkBack (Android) no login e em Tarefas | rótulo, função e estado lidos; botão de busca tem nome | | | | |
| 13 | Menu lateral no computador, tema escuro: afastar o mouse para a direita e voltar | o painel inclina para longe do mouse e fica plano perto dele; a luz acompanha sem travar | | | não se aplica | não se aplica |
| 14 | Menu lateral, nos dois temas: ler todos os itens, passar o mouse e abrir outro módulo | texto legível em qualquer ponto da luz; a pílula do item atual vai para o módulo novo | | | gaveta | gaveta |
| 15 | Clicar na esfera do pé do menu, recarregar e clicar de novo | o menu recolhe em trilho de ícones, continua recolhido depois de recarregar e volta ao tamanho cheio | | | não se aplica | não se aplica |
| 16 | Pedir menos movimento no sistema e reabrir a página | o menu fica plano e parado, sem perder função | | | | |
| 17 | Percorrer Início, Expedições, Processos, Pessoas e Sistema nos **dois temas** | fundo único, contorno neon em todos os cards, texto legível, nenhuma faixa marrom no tema escuro | | | | |
| 18 | Trocar o tema, recarregar e entrar em outro aparelho com a mesma conta | o tema escolhido continua valendo | | | | |
| 19 | Escolher um tema pela busca (Ctrl+K) e reabrir a busca em seguida | a busca abre com a lista, nunca vazia | | | não se aplica | não se aplica |
