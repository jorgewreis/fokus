# Pré-aceite operacional REI-873 — Piloto Fokus Law M1

**Estado:** piloto aceito no Law DEV, com dados sintéticos. Decisão de Jorge em 22/12/2026, 21:07: **continuar**. Não autoriza produção nem dados reais.

## Escopo já confirmado

- Projeto/público-alvo: piloto Fokus Law da 1ª Vara Crime de Ilhéus.
- Área do piloto: Central/Workspace essencial M1.
- Personalização de widgets: fora do M1; acompanhar nas issues próprias.
- Homologação técnica: somente dados sintéticos.
- Ambiente operacional para o ensaio: DEV, após confirmação do SHA implantado e dos usuários/perfis que participarão.

## Evidência técnica disponível

- REI-871: fluxos de Central M1, dados sintéticos, desktop/mobile e repetição de falhas; PR #620 integrado em `develop`.
- REI-874: contrato HTTP, `work.read`, autorização e isolamento; PR #621 integrado em `develop`. CI cobriu a integração MySQL.
- REI-872: 31 E2E centrais e 14 verificações axe WCAG 2.2 A/AA passaram no Chromium; relatório em [rei-872-checkout.md](./rei-872-checkout.md).
- CI e PRs: #620, #621 e #622.

## Ensaio de publicação DEV

- SHA de aplicação ensaiado: `6aa76f92540b7d3f7561425c0031549571381b66`.
- Workflow: [deploy DEV #50419848813](https://github.com/jorgewreis/fokus/actions/runs/50419848813), concluído com sucesso em 2026-12-19. Passaram typecheck, suíte da API, build, envio da release, migrações, ativação, prontidão e conferência de publicação.
- Verificação externa às 00:43 UTC: `https://law.ios1vcrime.com.br/` respondeu HTTP 200; `/api/health/ready` respondeu HTTP 200; cabeçalho `frame-ancestors` permite `https://dev.ios1vcrime.com.br` e `X-Robots-Tag` mantém o DEV fora de indexação.
- A última publicação habilita agora a revisão manual pelo shell no endereço `https://dev.ios1vcrime.com.br`, após login.

## Atualização de 22/12/2026

- Modelo visual homologado por Jorge às 20:50 (REI-885). Celular: "Testado no chrome e safari no celular", sem defeito relatado. Versões e aparelho não informados.
- Leitor de tela fora do piloto por enquanto, por decisão de Jorge. Limitação aceita, não aprovação.
- O ensaio será feito só por Jorge, trocando de perfil, pelo [roteiro do aceite](./rei-873-roteiro-aceite.md). Os itens 1 a 3 abaixo ficam atendidos ou substituídos por esse roteiro; 5 foi concluído com a decisão de Jorge; 4 segue pendente e condiciona a produção.

## Gates ainda pendentes

1. Revisão manual por Jorge em Chrome/Edge de computador, Chrome em Android, Safari em iPhone e tecnologia assistiva, conforme REI-691. Registrar versão, commit e resultado por combinação. Os cenários ainda não estão aprovados. A revisão cobre os temas claro e escuro ([rei-894-validacao-visual.md](./rei-894-validacao-visual.md)).
2. Confirmar se o SHA da última `develop` está implantado e saudável no Law DEV; a evidência de deploy conhecida é anterior às PRs #620–#622.
3. Definir participantes/perfis e janela monitorada do ensaio; usar apenas dados sintéticos até autorização aplicável.
4. Atualizar o checklist de produção REI-694 para este release. A documentação ainda lista tarefas operacionais abertas, incluindo ensaio de restauração no servidor, retenção/off-site de backup, logs de exceção visíveis e alertas operacionais.
5. Após o ensaio, registrar ocorrências, severidade, responsável, correção/reteste e decisão do responsável funcional e técnico: continuar, corrigir/retestar ou interromper.

## Registro do ensaio

| Campo | Registro |
|---|---|
| SHA implantado no DEV | `63254d8`, publicado com sucesso em 22/12/2026 ([deploy](https://github.com/jorgewreis/fokus/actions/runs/51196773783)) |
| Data e janela monitorada | Sem prazo fixo; registrar a data de cada passo |
| Participantes e perfis autorizados | Só Jorge, nos perfis chefia, servidor e administrador |
| Casos executados e evidências | Os 16 passos do [roteiro](./rei-873-roteiro-aceite.md), por declaração de Jorge ("Tudo ok"); sem resultado por passo, capturas nem versões |
| Incidentes/severidade/responsável | Nenhum defeito relatado |
| Revisão funcional (Jorge) | Aprovada em 22/12/2026 |
| Revisão técnica | Jorge acumula o papel técnico; CI verde na versão `63254d8` |
| Decisão | Continuar (Jorge, 22/12/2026, 21:07) |

**Regra de bloqueio:** não promover este piloto à produção até o [checklist de entrada](../security/checklist-entrada-producao-law.md) estar completo e assinado, com teste por uma segunda conta e revisão da limitação de leitor de tela. Nenhuma falha ou cenário indisponível conta como aprovação.
