'use client';

import type { LawControlList, LawSector } from '@fokus/contracts';
import { useQueries, useQuery } from '@tanstack/react-query';
import { lawQuery, workspacesQuery } from '../../../../lib/law-query';

type Choice = { spaceId: string; id: string };
const keyOf = ({ spaceId, id }: Choice) => `${spaceId} ${id}`;

/** Quem recebe a tarefa de revisão. Sem setor, o sistema não abre nada: a lista só destaca o que vence. */
export function ReviewSectorField({ current, value, onChange }: { current: LawControlList['reviewSector']; value: Choice | null; onChange: (next: Choice | null) => void }) {
  const spaces = useQuery(workspacesQuery());
  const sectors = useQueries({ queries: (spaces.data ?? []).map((space) => lawQuery<LawSector[]>(`/workspaces/${encodeURIComponent(space.id)}/sectors`)) });
  const several = (spaces.data?.length ?? 0) > 1;
  const options = (spaces.data ?? []).flatMap((space, index) => (sectors[index]?.data ?? []).filter((sector) => sector.status === 'active')
    .map((sector) => ({ spaceId: space.id, id: sector.id, name: several ? `${sector.name}, ${space.name}` : sector.name })));
  const failed = spaces.isError || sectors.some((query) => query.isError);
  const loading = spaces.isPending || sectors.some((query) => query.isPending);
  // O setor gravado continua à vista mesmo arquivado ou enquanto a leitura não termina: salvar não o troca sem querer.
  if (current && !options.some((option) => keyOf(option) === keyOf(current))) options.push({ ...current, name: loading || failed ? current.name : `${current.name} (arquivado)` });
  return (
    <>
      <label>Setor que recebe a revisão<select value={value ? keyOf(value) : ''} onChange={(event) => { const next = options.find((option) => keyOf(option) === event.target.value); onChange(next ? { spaceId: next.spaceId, id: next.id } : null); }}>
        <option value="">Nenhum, só destacar o que vence</option>
        {options.map((option) => <option key={keyOf(option)} value={keyOf(option)}>{option.name}</option>)}
      </select></label>
      <p className="panel-note">{value ? 'O sistema abre uma expedição de revisão para o setor quando o registro entra no prazo de aviso, e também para os já vencidos.' : 'Com um setor, o sistema abre sozinho a expedição de revisão no prazo de aviso.'}</p>
      {failed && <p className="panel-error" role="alert">Não foi possível carregar os setores.</p>}
    </>
  );
}
