import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DataTable, type DataColumn } from './data-table';

type Person = { id: string; name: string; role: string };
const people: Person[] = [{ id: 'a', name: 'Ana', role: 'Vítima' }, { id: 'b', name: 'Bruno', role: 'Réu' }];
const columns: DataColumn<Person>[] = [
  { id: 'name', header: 'Nome', rowHeader: true, cell: (person) => person.name },
  { id: 'role', header: 'Papel', className: 'pd-role', cell: (person) => person.role },
  { id: 'actions', header: 'Ações', hiddenHeader: true, cell: (person) => <button type="button">Abrir {person.name}</button> },
];

describe('DataTable', () => {
  it('draws scoped headers, row headers and the cells of each row', () => {
    const html = renderToStaticMarkup(<DataTable className="pd-table" aria-label="Pessoas" columns={columns} rows={people} getRowId={(person) => person.id} />);
    expect(html).toContain('<table class="pd-table" aria-label="Pessoas">');
    expect(html).toContain('<th scope="col">Nome</th><th scope="col" class="pd-role">Papel</th><th scope="col"><span class="visually-hidden">Ações</span></th>');
    expect(html).toContain('<tr><th scope="row">Ana</th><td class="pd-role">Vítima</td><td><button type="button">Abrir Ana</button></td></tr>');
  });

  it('leaves out hidden columns and shows the empty row across the visible ones', () => {
    const html = renderToStaticMarkup(<DataTable columns={columns} rows={[]} getRowId={(person) => person.id} hidden={['actions']}
      empty="Nenhuma pessoa" emptyClassName="permissions-empty" />);
    expect(html).not.toContain('Ações');
    expect(html).toContain('<tr><td class="permissions-empty" colSpan="2">Nenhuma pessoa</td></tr>');
  });

  it('wraps the table in a named, focusable scroll region only when the region has a label', () => {
    const named = renderToStaticMarkup(<DataTable columns={columns} rows={people} getRowId={(person) => person.id}
      scroll={{ className: 'task-table-scroll', label: 'Lista; role para ver as colunas', busy: true }} />);
    expect(named).toMatch(/^<div class="task-table-scroll" role="region" aria-label="Lista; role para ver as colunas" tabindex="0" aria-busy="true"><table>/);
    const plain = renderToStaticMarkup(<DataTable columns={columns} rows={people} getRowId={(person) => person.id} scroll={{ className: 'permissions-table-scroll' }} />);
    expect(plain).toMatch(/^<div class="permissions-table-scroll"><table>/);
  });
});
