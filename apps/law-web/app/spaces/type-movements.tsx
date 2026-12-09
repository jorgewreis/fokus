'use client';

import type { LawTypeMovements } from '@fokus/contracts';
import { useCallback, useEffect, useState } from 'react';
import { lawGet, lawSend } from '../../lib/law-api';
import { StreamIcon } from '../stream-icon';

type Found = { code: number; name: string };

/**
 * Quais movimentos da tabela unificada do CNJ equivalem a cada tipo de tarefa. O mapa só alimenta a sugestão
 * de vínculo nas consultas externas: nada muda na tarefa nem no processo.
 */
export function TypeMovements({ base, canManage }: { base: string; canManage: boolean }) {
  const [types, setTypes] = useState<LawTypeMovements[] | null>(null);
  const [problem, setProblem] = useState('');
  const [typeId, setTypeId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Found[]>([]);

  const load = useCallback(async () => {
    try { setTypes((await lawGet<{ types: LawTypeMovements[] }>(`${base}/task-types/movements`)).types); setProblem(''); }
    catch { setProblem('Não foi possível carregar os movimentos do CNJ.'); }
  }, [base]);
  useEffect(() => {
    let live = true;
    lawGet<{ types: LawTypeMovements[] }>(`${base}/task-types/movements`)
      .then((result) => { if (live) setTypes(result.types); }, () => { if (live) setProblem('Não foi possível carregar os movimentos do CNJ.'); });
    return () => { live = false; };
  }, [base]);

  useEffect(() => {
    if (query.trim().length < 2) return;
    let live = true;
    const timer = setTimeout(() => {
      lawGet<{ items: Found[] }>(`/cnj-tables/movement/search?q=${encodeURIComponent(query.trim())}`)
        .then((result) => { if (live) setFound(result.items); }).catch(() => { if (live) setFound([]); });
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [query]);

  const save = async (type: LawTypeMovements, codes: number[]) => {
    try { await lawSend('PUT', `${base}/task-types/${encodeURIComponent(type.typeId)}/movements`, { codes }); setQuery(''); setFound([]); await load(); }
    catch { setProblem('Não foi possível salvar os movimentos deste tipo.'); }
  };

  return (
    <section className="fs-card spaces-section" aria-labelledby="movements-heading">
      <h2 id="movements-heading">Movimentos do CNJ equivalentes</h2>
      <p className="spaces-muted">Usado para sugerir o vínculo entre uma tarefa concluída e o movimento do DataJud do mesmo tipo e do mesmo dia.</p>
      {problem ? <p role="alert">{problem}</p> : null}
      {types?.length === 0 ? <p className="spaces-muted">Não há tipos de tarefa neste espaço.</p> : null}
      <table className="spaces-table">
        <thead><tr><th>Tipo de tarefa</th><th>Movimentos do CNJ</th></tr></thead>
        <tbody>
          {(types ?? []).map((type) => (
            <tr key={type.typeId}>
              <td>{type.typeName}</td>
              <td>
                <ul className="movement-chips">
                  {type.movements.length === 0 ? <li className="spaces-muted">Nenhum</li> : null}
                  {type.movements.map((movement) => (
                    <li key={movement.code}>
                      <span>{movement.code} · {movement.name ?? 'fora da tabela'}</span>
                      {canManage ? <button type="button" aria-label={`Remover ${movement.code} de ${type.typeName}`}
                        onClick={() => void save(type, type.movements.filter((item) => item.code !== movement.code).map((item) => item.code))}><StreamIcon name="Remove-Square--Streamline-Ultimate.png" /></button> : null}
                    </li>
                  ))}
                </ul>
                {canManage ? (
                  typeId === type.typeId ? (
                    <div className="movement-search">
                      <input aria-label={`Buscar movimento para ${type.typeName}`} placeholder="Nome ou código do movimento" value={query}
                        onChange={(event) => setQuery(event.target.value)} />
                      {query.trim().length >= 2 && found.length > 0 ? (
                        <ul>
                          {found.filter((item) => !type.movements.some((movement) => movement.code === item.code)).map((item) => (
                            <li key={item.code}><button type="button"
                              onClick={() => void save(type, [...type.movements.map((movement) => movement.code), item.code])}>{item.code} · {item.name}</button></li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  ) : <button type="button" className="movement-add" onClick={() => { setTypeId(type.typeId); setQuery(''); setFound([]); }}>Adicionar movimento</button>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
