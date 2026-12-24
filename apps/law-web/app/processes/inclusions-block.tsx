'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchLaw, lawQuery, unitMembersQuery } from '../../lib/law-query';
import { useCallback, useMemo, useState, type FormEvent } from 'react';
import { LawApiError, lawSend, roleNames, type LawUnitMemberView } from '../../lib/law-api';
import { shortDate } from './labels';
import {
  activeInclusions,
  grantableMembers,
  memberLabel,
  requiresValidUntil,
  validUntilFromLocal,
  validityLabel,
  type ProcessInclusion,
} from './inclusions-model';
import { LoadingState, useConfirm } from '@fokus/ui';

type View =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; inclusions: ProcessInclusion[]; members: LawUnitMemberView[] };

const failures: Record<string, string> = {
  permission_denied: 'Seu perfil não permite conceder inclusão neste processo.',
  invalid_inclusion: 'Inclusão inválida. Confira a pessoa e o prazo.',
  process_not_found: 'Este processo não aceita inclusão (só graus 2 a 5).',
  inclusion_not_found: 'A inclusão já estava revogada.',
};

/** Concessão e revogação de acesso a processo restrito (graus 2–5). API: /processes/:id/inclusions. */
export function InclusionsBlock({ processId, canManage }: { processId: string; canManage: boolean }) {
  const path = `/processes/${encodeURIComponent(processId)}/inclusions`;
  const confirm = useConfirm();
  const inclusionsQuery = useQuery({ ...lawQuery<ProcessInclusion[]>(path), enabled: canManage });
  const membersQuery = useQuery({ ...unitMembersQuery(), enabled: canManage });
  const view: View = inclusionsQuery.data && membersQuery.data
    ? { status: 'ready', inclusions: inclusionsQuery.data, members: membersQuery.data }
    : inclusionsQuery.isError || membersQuery.isError ? { status: 'failed' } : { status: 'loading' };
  const [subject, setSubject] = useState('');
  const [untilLocal, setUntilLocal] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Depois de conceder ou revogar, a lista vem do servidor (e atualiza o cache).
  const load = useCallback(() => fetchLaw<ProcessInclusion[]>(path, { fresh: true }), [path]);

  const open = view.status === 'ready' ? activeInclusions(view.inclusions) : [];
  const { data: inclusions } = inclusionsQuery;
  const { data: members } = membersQuery;
  const candidates = useMemo(() => (inclusions && members ? grantableMembers(members, inclusions) : []), [inclusions, members]);
  const selected = view.status === 'ready' ? view.members.find((member) => member.subject === subject) : undefined;
  const needsDeadline = selected ? requiresValidUntil(selected.role) : false;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!subject || busy) return;
    const until = validUntilFromLocal(untilLocal);
    if (!until.ok) {
      setError(until.reason === 'past' ? 'Informe um prazo futuro.' : 'Prazo inválido.');
      return;
    }
    if (needsDeadline && until.iso === null) {
      setError('Administrador só recebe inclusão com prazo.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await lawSend('POST', path, { includedSubject: subject, validUntil: until.iso });
      setSubject('');
      setUntilLocal('');
      await load();
    } catch (failure) {
      setError(failure instanceof LawApiError
        ? failures[failure.code] ?? 'Não foi possível conceder a inclusão.'
        : 'Não foi possível conceder a inclusão.');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (includedSubject: string, label: string) => {
    if (busy) return;
    const revoked = await confirm({ title: 'Revogar inclusão?', message: `${label} deixa de ver este processo restrito.`, confirmLabel: 'Revogar', tone: 'danger' });
    if (!revoked) return;
    setError(null);
    setBusy(true);
    try {
      await lawSend('DELETE', `${path}/${encodeURIComponent(includedSubject)}`);
      await load();
    } catch (failure) {
      setError(failure instanceof LawApiError
        ? failures[failure.code] ?? 'Não foi possível revogar a inclusão.'
        : 'Não foi possível revogar a inclusão.');
    } finally {
      setBusy(false);
    }
  };

  if (!canManage) return null;

  const nameOf = (subjectId: string): string => {
    if (view.status !== 'ready') return subjectId;
    const member = view.members.find((item) => item.subject === subjectId);
    return member ? memberLabel(member) : subjectId;
  };

  return (
    <section aria-label="Inclusões de sigilo">
      <h3>Inclusões de sigilo</h3>
      <p className="panel-note">
        Quem recebe inclusão passa a ver este processo (graus 2 a 5) e as tarefas vinculadas. Administrador exige prazo.
      </p>
      {view.status === 'loading' && <LoadingState variant="lines" label="Carregando as inclusões…" />}
      {view.status === 'failed' && <p className="panel-note" role="status">Não foi possível carregar as inclusões.</p>}
      {view.status === 'ready' && (open.length === 0
        ? <p className="panel-note">Nenhuma inclusão vigente.</p>
        : (
          <ul className="processes-inclusions">
            {open.map((inclusion) => {
              const label = nameOf(inclusion.includedSubject);
              return (
                <li key={inclusion.includedSubject}>
                  <span>{label}</span>
                  <span className="processes-inclusion-meta">{validityLabel(inclusion, shortDate)}</span>
                  <button type="button" className="fs-btn act-interrupt" disabled={busy}
                    onClick={() => void revoke(inclusion.includedSubject, label)}>
                    Revogar
                  </button>
                </li>
              );
            })}
          </ul>
        ))}
      {view.status === 'ready' && (
        <form className="processes-form" onSubmit={(event) => void submit(event)} aria-label="Conceder inclusão" style={{ border: 0, padding: 0 }}>
          <label>Pessoa da unidade
            <select value={subject} required onChange={(event) => setSubject(event.target.value)} disabled={busy || candidates.length === 0}>
              <option value="">{candidates.length === 0 ? 'Ninguém disponível' : 'Selecione…'}</option>
              {candidates.map((member) => (
                <option key={member.subject} value={member.subject}>
                  {memberLabel(member)} · {roleNames[member.role]}
                </option>
              ))}
            </select>
          </label>
          <label>Validade{needsDeadline ? ' (obrigatória)' : ' (opcional)'}
            <input type="datetime-local" value={untilLocal} disabled={busy}
              onChange={(event) => setUntilLocal(event.target.value)} />
          </label>
          {error && <span className="processes-error" role="alert">{error}</span>}
          <div className="processes-actions">
            <button type="submit" className="fs-btn act-confirm" disabled={busy || !subject}>Conceder inclusão</button>
          </div>
        </form>
      )}
    </section>
  );
}
