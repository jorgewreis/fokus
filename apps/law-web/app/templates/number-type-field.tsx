'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { lawQuery } from '../../lib/law-query';
import './number-type.css';

export const documentTypesPath = (spaceId: string) => `/workspaces/${encodeURIComponent(spaceId)}/document-types`;

/** Marca a tarefa que gera o número do documento e escolhe de qual tipo. A contagem é do setor de quem conclui. */
export function NumberTypeField({ spaceId, value, onChange }: { spaceId: string; value: string | undefined; onChange: (typeId: string | undefined) => void }) {
  const types = useQuery(lawQuery<Array<{ id: string; name: string }>>(documentTypesPath(spaceId)));
  const list = types.data ?? [];
  return (
    <div className="number-type" data-on={Boolean(value)}>
      <label className="number-type__check"><input type="checkbox" checked={Boolean(value)} disabled={!list.length} onChange={(event) => onChange(event.target.checked ? list[0]?.id : undefined)} /> Gera número ao concluir</label>
      {value && <>
        <label>Tipo de documento
          <select value={value} onChange={(event) => onChange(event.target.value)}>{list.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}</select>
        </label>
        <p className="panel-note">O número segue a contagem do setor de quem concluir. Tipos e contagens ficam em <Link href="/expedicoes/configuracao/numeracao">Numeração</Link>.</p>
      </>}
      {types.isError && <p className="panel-error" role="alert">Não foi possível carregar os tipos de documento.</p>}
    </div>
  );
}
