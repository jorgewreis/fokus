'use client';

import type { LawDocumentNumberPreview } from '@fokus/contracts';
import { LoadingState } from '@fokus/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { lawQuery } from '../../lib/law-query';
import './number-choice.css';

const numberPath = (spaceId: string, taskId: string) => `/workspaces/${encodeURIComponent(spaceId)}/work-items/${encodeURIComponent(taskId)}/number`;

/**
 * O número que a conclusão vai gerar. O servidor numera pelo setor dele e não escolhe nada; a chefia e a magistrada escolhem o setor,
 * que já vem sugerido. O número em si só sai quando a tarefa é concluída.
 */
export function useNumberChoice(spaceId: string, taskId: string, enabled: boolean) {
  const query = useQuery({ ...lawQuery<{ numbering: LawDocumentNumberPreview | null }>(numberPath(spaceId, taskId)), enabled, staleTime: 0 });
  const [picked, setPicked] = useState('');
  const numbering = enabled ? query.data?.numbering ?? null : null;
  const choosing = Boolean(numbering?.choices && !numbering.issued);
  return {
    numbering, loading: enabled && query.isPending, failed: enabled && query.isError,
    sectorId: choosing ? picked || numbering?.sector?.id || '' : '', pick: setPicked,
    /** Sem setor não há de onde contar. */
    ready: !enabled || (query.isSuccess && (!numbering || Boolean(numbering.issued || numbering.sector))),
  };
}

export function NumberChoice({ choice }: { choice: ReturnType<typeof useNumberChoice> }) {
  const { numbering } = choice;
  if (choice.loading) return <LoadingState variant="lines" label="Verificando a numeração…" count={1} />;
  if (choice.failed) return <p className="panel-error" role="alert">Não foi possível verificar a numeração. Feche e tente de novo.</p>;
  if (!numbering) return null;
  if (numbering.issued) return <p className="number-choice">Esta tarefa já gerou o número<strong>{numbering.type} {numbering.issued}</strong>Ele continua o mesmo.</p>;
  if (numbering.choices) {
    if (!numbering.choices.length) return <p className="panel-error" role="alert">A unidade não tem setor ativo para numerar o documento. Cadastre em Sistema, Setores.</p>;
    return (
      <>
        <label>Setor que expede: {numbering.type}
          <select value={choice.sectorId} onChange={(event) => choice.pick(event.target.value)}>
            {numbering.choices.map((sector) => <option key={sector.id} value={sector.id}>{sector.name}</option>)}
          </select>
        </label>
        <p className="task-muted">O número segue a contagem do setor escolhido.</p>
      </>
    );
  }
  if (!numbering.sector) return <p className="panel-error" role="alert">Você ainda não está em nenhum setor, e o número sai pelo seu setor. Peça à chefia para incluir você em um.</p>;
  return <p className="number-choice">Ao concluir, será gerado o próximo número<strong>{numbering.type}, {numbering.sector.name}</strong></p>;
}
