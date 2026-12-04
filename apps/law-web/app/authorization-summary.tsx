'use client';

import { roleNames } from '../lib/law-api';
import { useLawSession } from './session-context';

export function AuthorizationSummary() {
  const { authorization } = useLawSession();

  if (!authorization) return <p className="notice" role="status">Sua conta não tem perfil nesta unidade. Solicite o cadastro ao administrador.</p>;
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
