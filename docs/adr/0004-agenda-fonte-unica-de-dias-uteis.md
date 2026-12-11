# ADR-0004: Agenda como fonte única de dias úteis, sigilo do motivo do afastamento e divisão Cloud x Law

- Status: Aceito (decisões do Jorge em 11/12/2026, série REI-711)
- Escopo: módulo Gestão do Sistema do Fokus Law

## Decisões

1. **Dias úteis.** A Agenda da unidade (feriados, dias sem expediente, escala de afastamentos) é a única fonte de dias úteis. Prazos de tarefas, escalada de prioridade, substituições e distribuição leem dela e não mantêm calendário próprio.
2. **Prazos.** Prazos contam em dias corridos; o vencimento que cai em dia sem expediente passa ao próximo dia útil (CPP, art. 798, § 3º). A subida de prioridade a cada 5 dias vencidos conta dias úteis. Na transição, tarefas abertas com vencimento em dia sem expediente foram ajustadas automaticamente, com registro no histórico.
3. **Sigilo do motivo.** O motivo e a observação do afastamento são cifrados (AES-256-GCM, chave derivada do segredo de identidade da API, linha como dado autenticado), só são devolvidos a quem tem `absences.manage` (magistrada e chefia) e nunca entram no texto da auditoria. A mesma regra vale para a listagem, o detalhe e a exportação.
4. **Cloud edita, Law consulta.** Assinatura, plano e dados cadastrais da unidade nascem no Fokus Cloud. O Cloud projeta um resumo assinado (HMAC) para o Law a cada 15 minutos; o Law apenas consulta e oferece o atalho "Gerenciar no portal". O Law não altera esses dados.
5. **Disponibilidade por plano.** Qualquer usuário recebe do Law apenas a disponibilidade dos módulos (nome do plano, situação, módulos e ofertas) para esmaecer o trilho; os detalhes da assinatura exigem `subscription.read`, restrita ao administrador. O bloqueio só vale quando a assinatura está ativa ou em carência.

## Consequências
Mudar o calendário muda todos os prazos futuros num só lugar. O motivo do afastamento exige o segredo de identidade estável: trocá-lo torna ilegíveis os motivos já gravados. Dados cadastrais ficam vazios no Law até o Cloud guardá-los.
