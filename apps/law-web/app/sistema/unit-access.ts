'use client';

import { fetchLaw } from '../../lib/law-query';
import { useCallback, useEffect, useState } from 'react';
import {
  lawGet,
  type LawAuthorizationView,
  type LawProfileAuditView,
  type LawRoleProfileView,
  type LawUnitMemberView,
} from '../../lib/law-api';

/**
 * Dados de acesso da unidade, comuns às telas Usuários e Perfis de Gestão do Sistema (REI-713 e
 * REI-714): o perfil de quem consulta, os perfis da unidade, as pessoas e as últimas alterações.
 * Recarrega a cada 30 s enquanto nada estiver sendo editado (`paused`).
 */
export function useUnitAccess(paused: boolean) {
  const [authorization, setAuthorization] = useState<LawAuthorizationView | null>(null);
  const [profiles, setProfiles] = useState<LawRoleProfileView[] | null>(null);
  const [members, setMembers] = useState<LawUnitMemberView[]>([]);
  const [audit, setAudit] = useState<LawProfileAuditView[]>([]);
  const [failed, setFailed] = useState(false);

  const refresh = useCallback(async () => {
    const [currentAuthorization, nextProfiles, nextMembers, nextAudit] = await Promise.all([
      lawGet<LawAuthorizationView>('/auth/authorization'),
      lawGet<LawRoleProfileView[]>('/authorization/profiles'),
      // Sempre do servidor: esta tela grava perfis e convites, e a resposta atualiza a lista das outras telas.
      fetchLaw<LawUnitMemberView[]>('/authorization/members', { fresh: true }),
      lawGet<LawProfileAuditView[]>('/authorization/audit'),
    ]);
    setAuthorization(currentAuthorization);
    setProfiles(nextProfiles);
    setMembers(nextMembers);
    setAudit(nextAudit);
    setFailed(false);
    return nextProfiles;
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(refresh).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [refresh]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!paused) void refresh().catch(() => undefined);
    }, 30000);
    return () => window.clearInterval(timer);
  }, [refresh, paused]);

  const canManage = Boolean(authorization && authorization.role === 'administrator' && authorization.permissions.includes('profiles.manage'));

  function retry() {
    setFailed(false);
    void refresh().catch(() => setFailed(true));
  }

  return { authorization, profiles, members, audit, failed, setFailed, canManage, refresh, retry };
}

export function dateLabel(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? '—' : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(date);
}

export function identifier(subject: string): string {
  return subject.length > 16 ? `${subject.slice(0, 8)}…${subject.slice(-4)}` : subject;
}

/** Tons de uma mesma matiz (roxo do guia), com o verde oliva como último tom de apoio. */
export const profileShades = ['#3B1F5C', '#6B4A8A', '#9B84B5', '#C5B8D6', '#B7BE7E'];
