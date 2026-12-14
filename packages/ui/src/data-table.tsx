import { columnVisibilityFeature, createColumnHelper, tableFeatures, useTable, type RowData } from '@tanstack/react-table';
import { useMemo, type CSSProperties, type ReactNode } from 'react';

const features = tableFeatures({ columnVisibilityFeature });

export type DataColumn<Row> = {
  id: string;
  /** Texto do cabeçalho. Com `hiddenHeader`, só o leitor de tela o lê (coluna de ações, de seleção). */
  header: ReactNode;
  hiddenHeader?: boolean;
  cell: (row: Row, index: number) => ReactNode;
  /** A célula vira `<th scope="row">`: o leitor de tela a lê como nome da linha ao andar pelas outras colunas. */
  rowHeader?: boolean;
  /** Classe da célula de cabeçalho e das células desta coluna. */
  className?: string;
};

export type DataTableProps<Row> = {
  columns: readonly DataColumn<Row>[];
  rows: readonly Row[];
  getRowId: (row: Row) => string;
  /** Colunas que não aparecem (escolha de exibição ou permissão), pelo `id`. */
  hidden?: readonly string[];
  className?: string;
  'aria-label'?: string;
  /** Texto lido antes da tabela, fora da tela (`<caption>`), para explicar o que ela mostra. */
  caption?: ReactNode;
  captionClassName?: string;
  rowClassName?: (row: Row) => string | undefined;
  rowStyle?: (row: Row, index: number) => CSSProperties | undefined;
  /** Linha única, ocupando todas as colunas, quando não há linhas (ex.: "Nenhuma pessoa corresponde a essa busca"). */
  empty?: ReactNode;
  emptyClassName?: string;
  /**
   * Caixa com rolagem horizontal em volta da tabela. Com `label`, a caixa entra no Tab e ganha nome (`role="region"`),
   * para quem usa só o teclado conseguir rolar uma tabela mais larga que a tela.
   */
  scroll?: { className: string; label?: string; busy?: boolean };
};

/**
 * Tabela de dados do Fokus (Etapa 3b), sobre o TanStack Table: cabeçalho com `scope="col"`, colunas que somem por `id`,
 * linha de vazio e caixa de rolagem acessível. As telas descrevem as colunas; a marcação é sempre a mesma.
 */
export function DataTable<Row extends RowData>({
  columns, rows, getRowId, hidden, className, caption, captionClassName, rowClassName, rowStyle, empty, emptyClassName, scroll, ...rest
}: DataTableProps<Row>) {
  const byId = new Map(columns.map((column) => [column.id, column]));
  // O TanStack só guarda os ids (ordem e visibilidade); a célula é desenhada aqui, chamando `cell` como função. Com o
  // `FlexRender`, `cell` viraria um componente, e uma tela que escreve as colunas inline criaria um componente novo a
  // cada render: o conteúdo da célula seria desmontado e remontado, e um campo de busca dentro dela perderia o foco.
  const ids = columns.map((column) => column.id).join('\u0000');
  const tableColumns = useMemo(() => {
    const helper = createColumnHelper<typeof features, Row>();
    return helper.columns(ids.split('\u0000').map((id) => helper.display({ id })));
  }, [ids]);
  const table = useTable({
    features,
    columns: tableColumns,
    data: rows as Row[],
    getRowId: (row) => getRowId(row),
    state: { columnVisibility: Object.fromEntries((hidden ?? []).map((id) => [id, false])) },
  });
  const visible = table.getVisibleLeafColumns();
  const tableRows = table.getRowModel().rows;

  const content = (
    <table className={className} aria-label={rest['aria-label']}>
      {caption ? <caption className={captionClassName}>{caption}</caption> : null}
      <thead>
        <tr>
          {visible.map((column) => {
            const spec = byId.get(column.id)!;
            return (
              <th key={column.id} scope="col" className={spec.className}>
                {spec.hiddenHeader ? <span className="visually-hidden">{spec.header}</span> : spec.header}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {tableRows.map((row) => (
          <tr key={row.id} className={rowClassName?.(row.original)} style={rowStyle?.(row.original, row.index)}>
            {row.getVisibleCells().map((cell) => {
              const spec = byId.get(cell.column.id)!;
              const content = spec.cell(row.original, row.index);
              return spec.rowHeader
                ? <th key={cell.id} scope="row" className={spec.className}>{content}</th>
                : <td key={cell.id} className={spec.className}>{content}</td>;
            })}
          </tr>
        ))}
        {tableRows.length === 0 && empty ? <tr><td className={emptyClassName} colSpan={visible.length}>{empty}</td></tr> : null}
      </tbody>
    </table>
  );

  if (!scroll) return content;
  return scroll.label
    ? <div className={scroll.className} role="region" aria-label={scroll.label} tabIndex={0} aria-busy={scroll.busy || undefined}>{content}</div>
    : <div className={scroll.className} aria-busy={scroll.busy || undefined}>{content}</div>;
}
