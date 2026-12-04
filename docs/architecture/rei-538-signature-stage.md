# REI-538: assinatura como etapa

`awaiting_signature` ("Aguardando assinatura") é uma etapa do fluxo, entre "Em andamento" e
"Concluída". A migração 019 a inclui nos espaços já provisionados. O Fokus Law guarda apenas quem
assina e em qual sistema: nenhuma rota ou tabela recebe documento.

## Rotas

| Rota | Permissão | Efeito |
|---|---|---|
| `PATCH /workspaces/:spaceId/work-items/:workItemId/stage` | `work.update` | entrar na etapa cria a pendência; `signature` opcional substitui o padrão |
| `GET /workspaces/:spaceId/signatures` | `work.read` | pendências de quem pede, filtradas por sigilo |
| `POST /workspaces/:spaceId/signatures/:signatureId/completion` | `work.update`, só quem assina | baixa e conclusão da tarefa |
| `GET`/`PUT /workspaces/:spaceId/signature-settings` | `work.read` / `work.catalog.manage` | signatário e sistema padrão do espaço |

Recusas ao pedir (409): `signature_signer_missing`, `signature_system_missing`, `invalid_signer`,
`signer_without_access`. Concluir pela rota de etapa responde `409 signature_required`. Sair da
etapa por devolução ou cancelamento retira a pendência.

Auditoria: `work.signature.requested`, `.completed`, `.withdrawn` e `.settings_changed`.

O aviso é a pendência na lista de quem assina, com a contagem na aba "Assinaturas". A central de
avisos é a REI-527.

## Premissas, sujeitas a confirmação

- Só magistrada ativa da unidade assina; sendo a única, é o padrão quando nada foi configurado.
- A baixa conclui a tarefa.
- Pela regra vigente de sigilo (REI-533), o perfil de magistrada não lê processos de grau 1, então
  a assinatura deles é recusada. Confirmar se a regra deve mudar.
- Construção segue o protótipo da REI-536, ainda sem aprovação registrada.
