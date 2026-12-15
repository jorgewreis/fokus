import type { LawWorkSpaceSummary } from '@fokus/contracts';

// Arquivo próprio (REI-777): a Hierarquia usa só este seletor, e importá-lo de task-workspace.tsx trazia para a tela
// todo o módulo de tarefas, com o CSS da lista, do quadro, do calendário e dos avisos.
export function WorkspaceSelect({ spaces, value, disabled, onChange }: {
  spaces: readonly LawWorkSpaceSummary[];
  value: string;
  disabled?: boolean;
  onChange: (spaceId: string) => void;
}) {
  return (
    <label className="tasks-space">Espaço de trabalho
      <select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        {spaces.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
  );
}
