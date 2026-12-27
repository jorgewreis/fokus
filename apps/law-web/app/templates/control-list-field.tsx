'use client';

import type { LawControlList } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { lawQuery } from '../../lib/law-query';
import './number-type.css';

/** Marca a tarefa que alimenta uma lista de controle. Quem conclui diz as pessoas e a data-base. */
export function ControlListField({ value, onChange }: { value: string | undefined; onChange: (listId: string | undefined) => void }) {
  const query = useQuery(lawQuery<{ lists: LawControlList[] }>('/control-lists'));
  // A de réus presos se preenche sozinha, com as prisões registradas no processo.
  const lists = (query.data?.lists ?? []).filter((list) => list.source === 'manual');
  return (
    <div className="number-type" data-on={Boolean(value)}>
      <label className="number-type__check"><input type="checkbox" checked={Boolean(value)} disabled={!value && !lists.length} onChange={(event) => onChange(event.target.checked ? lists[0]?.id : undefined)} /> Inclui em lista de controle ao concluir</label>
      {value && <>
        <label>Lista
          <select value={value} onChange={(event) => onChange(event.target.value)}>
            {!lists.some((list) => list.id === value) && <option value={value}>Lista indisponível</option>}
            {lists.map((list) => <option key={list.id} value={list.id}>{list.name}</option>)}
          </select>
        </label>
        <p className="panel-note">Quem concluir escolhe as pessoas do processo e a data-base.</p>
      </>}
      {!value && query.isSuccess && !lists.length && <p className="panel-note">Nenhuma lista disponível. Crie em <Link href="/expedicoes/configuracao/listas">Listas</Link>.</p>}
      {query.isError && <p className="panel-error" role="alert">Não foi possível carregar as listas de controle.</p>}
    </div>
  );
}
