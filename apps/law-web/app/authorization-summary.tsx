'use client';

import { useEffect, useState } from 'react';

type Authorization = {
  role: 'administrator' | 'lead' | 'server';
  moduleEnabled: boolean;
  permissions: string[];
  substitute: boolean;
};

const roleNames: Record<Authorization['role'], string> = {
  administrator: 'Administrador',
  lead: 'Chefia',
  server: 'Servidor',
};

export function AuthorizationSummary() {
  const [authorization, setAuthorization] = useState<Authorization | null>(null);
  const baseUrl = process.env.NEXT_PUBLIC_LAW_API_BASE_URL;
  const [message, setMessage] = useState(baseUrl ? 'Consultando as permissões da sessão…' : 'Serviço de autorização não configurado.');

  useEffect(() => {
    if (!baseUrl) return;
    let active = true;
    fetch(`${baseUrl}/auth/authorization`, { credentials: 'include', cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error(response.status === 401 ? 'Entre no Fokus Cloud para consultar seu perfil.' : 'Perfil da unidade indisponível.');
        return await response.json() as Authorization;
      })
      .then((result) => {
        if (!active) return;
        setAuthorization(result);
        setMessage('');
      })
      .catch((error: unknown) => {
        if (active) setMessage(error instanceof Error ? error.message : 'Não foi possível consultar as permissões.');
      });
    return () => { active = false; };
  }, [baseUrl]);

  if (!authorization) return <p className="notice" role="status">{message}</p>;
  return (
    <section aria-labelledby="authorization-title" className="authorization-card">
      <h2 id="authorization-title">Seu acesso nesta unidade</h2>
      <p>Perfil: <strong>{roleNames[authorization.role]}</strong></p>
      <p>Módulo Fokus Law: <strong>{authorization.moduleEnabled ? 'habilitado pela assinatura' : 'indisponível pela assinatura'}</strong></p>
      {authorization.substitute && <p>Você está designado como substituto ativo.</p>}
      {!authorization.moduleEnabled && <p role="alert">A assinatura não habilita operações do módulo. Solicite a regularização ao administrador.</p>}
      <p>Recursos autorizados para sua conta nesta unidade:</p>
      <ul>
        {authorization.moduleEnabled && authorization.permissions.includes('work.read') && <li>Consultar tarefas autorizadas</li>}
        {authorization.moduleEnabled && authorization.permissions.includes('work.create') && <li>Criar tarefas</li>}
        {authorization.moduleEnabled && authorization.permissions.includes('work.update') && <li>Atualizar tarefas</li>}
        {authorization.moduleEnabled && authorization.permissions.includes('work.assign') && <li>Atribuir responsáveis</li>}
        {authorization.moduleEnabled && authorization.permissions.includes('work.confirm_assignment') && <li>Confirmar atribuições</li>}
        {authorization.moduleEnabled && authorization.permissions.includes('profiles.manage') && <li>Gerenciar perfis e permissões</li>}
        {authorization.moduleEnabled && authorization.permissions.includes('unit.policies.manage') && <li>Gerenciar políticas da unidade</li>}
      </ul>
    </section>
  );
}
