# Perfis e regra de usuários do Fokus Law

Documento de evidência de código (REI-313). Descreve o que existe em `apps/law-api/src/authorization.ts` em 10/12/2026. Não propõe mudança de acesso. O Law sob demanda é tratado à parte e não está coberto aqui.

## Perfis de sistema

Existem quatro papéis de sistema: Administrador, Magistrada, Chefia e Servidor. Cada unidade pode criar perfis personalizados a partir de um papel base. Um perfil personalizado parte das permissões do papel base e a unidade concede ou nega permissões por exceção. Uma pessoa pode ter vários perfis na unidade e atua com um por vez; as permissões efetivas respeitam o perfil escolhido em "Atuando como", e a troca é auditada.

## Permissões por ação

O catálogo tem 20 permissões (a contagem anterior não incluía `subscription.read`, REI-721): leitura, criação, alteração, atribuição e confirmação de atribuição de trabalho; gestão do catálogo de trabalho; leitura e criação de processo; leitura e gestão de pessoa; leitura e gestão de perfis; gestão das políticas da unidade; gestão de substituições de chefia; gestão das inclusões em processo sigiloso; leitura da auditoria; gestão de feriados e dias sem expediente da Agenda; gestão de afastamentos de servidores (REI-715); convidar e cadastrar pessoas, `members.invite` (REI-727).

| Permissão | Administrador | Magistrada | Chefia | Servidor |
|---|---|---|---|---|
| work.read, work.create, work.update | sim | sim | sim | sim |
| work.assign, work.confirm_assignment | sim | sim | sim | não |
| work.catalog.manage | sim | sim | sim | não |
| process.read, process.create | sim | sim | sim | sim |
| person.read, person.manage | sim | sim | sim | sim |
| profiles.read | sim | sim | sim | não |
| profiles.manage, unit.policies.manage | sim | não | não | não |
| substitutes.manage | sim | sim | sim | não |
| members.invite (convidar e cadastrar pessoas) | sim | não | sim | não |
| process.inclusions.manage | não | sim | sim | não |
| audit.read | sim | sim | sim | não |
| agenda.manage | sim | sim | sim | não |
| absences.manage | não | sim | sim | não |

## Regras de usuários

1. O perfil Administrador é o único que gerencia perfis e políticas da unidade. Um perfil personalizado de outra base não pode receber `profiles.manage` nem `unit.policies.manage`, e um personalizado de base Administrador precisa manter `profiles.manage`.
2. A permissão de inclusões em processo sigiloso e a de gerir afastamentos só existem nas bases Magistrada e Chefia. O Administrador não as recebe, porque o motivo de um afastamento é dado sensível. Todos na unidade consultam a Agenda; só quem gerencia vê tipo, motivo e observação de um afastamento.
3. Sigilo de processo: Magistrada e Chefia leem todos os graus. O grau 0 é público na unidade. O grau 1 é lido pelo Servidor. Os graus 2 a 5 exigem inclusão explícita no processo, independente do perfil; o Administrador só lê com inclusão por prazo determinado.
4. Servidor suspenso perde o acesso na unidade; a mudança de situação é auditada.
5. A substituição de chefia tem início, fim e situação derivada das datas (agendada, ativa, encerrada, revogada).
6. Toda alteração de perfil, permissão, situação ou substituição gera evento de auditoria com o ator.

## Pendente

Publicar este texto na documentação comercial depende de revisão do Jorge, que também decide o recorte por versão (Advocacia, Poder Público Geral e Judicial).
