export type AcervoFilter = {
  /** Parâmetro da URL que guarda o filtro. */
  param: string;
  label: string;
  /** Como o nome entra em "Filtrar por …". */
  by: string;
  all: string;
  value: string | null;
  options: ReadonlyArray<{ value: string; label: string }>;
};

/** Um filtro do Acervo; o mesmo na barra do computador e no painel do celular. */
export function FilterSelect({ filter, onChange }: { filter: AcervoFilter; onChange: (value: string | null) => void }) {
  return (
    <select aria-label={`Filtrar por ${filter.by}`} value={filter.value ?? ''} onChange={(event) => onChange(event.target.value || null)}>
      <option value="">{filter.all}</option>
      {filter.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  );
}
