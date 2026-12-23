import { Button, Dialog, Icon } from '@fokus/ui';
import { FilterSelect, type AcervoFilter } from './filter-select';
import './acervo-filters.css';

/** Filtros do Acervo no celular (REI-923): painel que sobe da base. Cada escolha já vale; o botão do pé só o fecha. */
export function AcervoFilters({ filters, result, filtering, onChange, onClear, onClose }: {
  filters: readonly AcervoFilter[]; result: string | null; filtering: boolean;
  onChange: (param: string, value: string | null) => void; onClear: () => void; onClose: () => void;
}) {
  return (
    <Dialog placement="bottom" className="acervo-filters law-panel" aria-labelledby="acervo-filters-title" dismissOnBackdrop onDismiss={onClose}>
      <header><h2 id="acervo-filters-title">Filtros</h2><button type="button" aria-label="Fechar os filtros" onClick={onClose}><Icon name="x" size={20} /></button></header>
      {filters.map((filter) => (
        <div key={filter.param} className="acervo-filters__field" data-active={filter.value ? true : undefined}>
          <span aria-hidden="true">{filter.label}</span>
          <FilterSelect filter={filter} onChange={(value) => onChange(filter.param, value)} />
        </div>
      ))}
      <footer>
        <Button action="clear" isDisabled={!filtering} onClick={onClear}>Limpar</Button>
        <Button action="confirm" onClick={onClose}>{result ? `Ver ${result}` : 'Ver processos'}</Button>
      </footer>
    </Dialog>
  );
}
