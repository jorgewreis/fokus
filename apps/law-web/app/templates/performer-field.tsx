'use client';

import { lawShortName } from '@fokus/contracts';
import type { LawSector } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { lawQuery, spaceMembersQuery } from '../../lib/law-query';
import { useAbsentToday, withAbsence } from '../tasks/absent-today';
import type { Performer } from './task-model-form';
import './performer-field.css';

const KINDS = { sector: 'Setor', person: 'Pessoa' } as const;

/** Setores e pessoas da unidade, com o nome de quem o modelo aponta. */
export function usePerformers(spaceId: string) {
  const base = `/workspaces/${encodeURIComponent(spaceId)}`;
  const sectors = useQuery({ ...lawQuery<LawSector[]>(`${base}/sectors`), enabled: Boolean(spaceId) });
  const members = useQuery({ ...spaceMembersQuery(base), enabled: Boolean(spaceId) });
  const memberName = (subject: string) => lawShortName(members.data?.find((member) => member.subject === subject)?.displayName) || subject;
  return {
    sectors: (sectors.data ?? []).filter((sector) => sector.status === 'active'), members: members.data ?? [], memberName, failed: sectors.isError || members.isError,
    nameOf: (performer: Performer) => (performer.kind === 'person' ? memberName(performer.id) : sectors.data?.find((sector) => sector.id === performer.id)?.name ?? 'Setor arquivado'),
  };
}

/** Quem faz a tarefa, e se ela é a assinatura. */
export function PerformerField({ spaceId, name, value, isSignature, onChange, onSignature }: {
  spaceId: string; name: string; value: Performer; isSignature: boolean; onChange: (next: Performer) => void; onSignature: (next: boolean) => void;
}) {
  const { sectors, members, failed } = usePerformers(spaceId);
  const absent = useAbsentToday();
  const list = value.kind === 'sector' ? sectors.map((sector) => ({ id: sector.id, name: sector.name }))
    : members.map((member) => ({ id: member.subject, name: withAbsence(member.displayName ?? member.subject, member.subject, absent) }));
  return (
    <div className="performer">
      <fieldset className="builder-choice">
        <legend>Quem faz</legend>
        {(Object.keys(KINDS) as Performer['kind'][]).map((kind) => (
          <label key={kind}><input type="radio" name={`${name}-performer`} checked={value.kind === kind} onChange={() => onChange({ kind, id: '' })} /><span>{KINDS[kind]}</span></label>
        ))}
        <select aria-label={KINDS[value.kind]} value={list.some((item) => item.id === value.id) ? value.id : ''} onChange={(event) => onChange({ ...value, id: event.target.value })}>
          <option value="" disabled>{value.kind === 'sector' ? 'Escolha o setor' : 'Escolha a pessoa'}</option>
          {list.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </fieldset>
      {value.kind === 'sector' && <p className="panel-note">Recebe quem do setor teve menos pontos nos últimos 30 dias. Quem está afastado não recebe, e a ordem da fila só desempata.</p>}
      <label className="performer__check"><input type="checkbox" checked={isSignature} onChange={(event) => onSignature(event.target.checked)} /> É assinatura</label>
      {isSignature && <p className="panel-note">Quem faz é quem assina: a tarefa aparece em Assinaturas para essa pessoa. A baixa libera a próxima, e a devolução volta para a tarefa anterior.</p>}
      {failed && <p className="panel-error" role="alert">Não foi possível carregar os setores e as pessoas.</p>}
    </div>
  );
}
