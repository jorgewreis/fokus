'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchLaw, LAW_LIVE_EVERY_MS, lawQuery, unitMembersQuery } from '../../lib/law-query';
import { useCallback, useState } from 'react';
import {
  type LawAuthorizationView,
  type LawProfileAuditView,
  type LawRoleProfileView,
  type LawUnitMemberView,
} from '../../lib/law-api';
import { formatCourtMoment } from '../../lib/dates';

const AUTHORIZATION = '/auth/authorization';
const PROFILES = '/authorization/profiles';
const AUDIT = '/authorization/audit';
const NO_MEMBERS: LawUnitMemberView[] = [];
const NO_AUDIT: LawProfileAuditView[] = [];

/**
 * Dados de acesso da unidade, comuns às telas Usuários e Perfis de Gestão do Sistema (REI-713 e
 * REI-714): o perfil de quem consulta, os perfis da unidade, as pessoas e as últimas alterações.
 * Recarrega a cada 30 s enquanto nada estiver sendo editado (`paused`).
 */
export function useUnitAccess(paused: boolean) {
  // Sempre do servidor ao abrir (staleTime 0): esta tela grava perfis e convites, e a resposta atualiza a lista das
  // outras telas. Uma releitura que falha mantém o que já está na tela.
  const live = { staleTime: 0, refetchInterval: paused ? false : LAW_LIVE_EVERY_MS } as const;
  const authorizationQuery = useQuery({ ...lawQuery<LawAuthorizationView>(AUTHORIZATION), ...live });
  const profilesQuery = useQuery({ ...lawQuery<LawRoleProfileView[]>(PROFILES), ...live });
  const membersQuery = useQuery({ ...unitMembersQuery(), ...live });
  const auditQuery = useQuery({ ...lawQuery<LawProfileAuditView[]>(AUDIT), ...live });
  const [actionFailed, setFailed] = useState(false);
  const all = [authorizationQuery, profilesQuery, membersQuery, auditQuery];
  const failed = actionFailed || all.some((query) => query.isError && query.data === undefined);
  const authorization = authorizationQuery.data ?? null;
  const profiles = profilesQuery.data ?? null;
  const members = membersQuery.data ?? NO_MEMBERS;
  const audit = auditQuery.data ?? NO_AUDIT;

  /** Lê tudo de novo do servidor; quem chama trata a falha. Devolve os perfis lidos. */
  const refresh = useCallback(async () => {
    const [, nextProfiles] = await Promise.all([
      fetchLaw<LawAuthorizationView>(AUTHORIZATION, { fresh: true }),
      fetchLaw<LawRoleProfileView[]>(PROFILES, { fresh: true }),
      fetchLaw<LawUnitMemberView[]>('/authorization/members', { fresh: true }),
      fetchLaw<LawProfileAuditView[]>(AUDIT, { fresh: true }),
    ]);
    setFailed(false);
    return nextProfiles;
  }, []);

  const canManage = Boolean(authorization && authorization.role === 'administrator' && authorization.permissions.includes('profiles.manage'));

  function retry() {
    setFailed(false);
    void refresh().catch(() => setFailed(true));
  }

  return { authorization, profiles, members, audit, failed, setFailed, canManage, refresh, retry };
}

export function dateLabel(value: string): string {
  return formatCourtMoment(value) || '—';
}

export function identifier(subject: string): string {
  return subject.length > 16 ? `${subject.slice(0, 8)}…${subject.slice(-4)}` : subject;
}

