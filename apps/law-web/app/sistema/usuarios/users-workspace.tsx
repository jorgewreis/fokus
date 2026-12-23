'use client';

import { bondLabel, revokeReasonProblem, todayOfUnit, validityLabel } from './access-lifecycle-model';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState, type FormEvent } from 'react';
import { DataTable, Dialog, Field, PageHeading, PageShell, Icon } from '@fokus/ui';
import { FloatingMenu } from '../../floating-menu';
import { Count, percent, stagger } from '../../analytics/chart-basics';
import { LawApiError, lawSend, type LawInvitationList, type LawUnitMemberView } from '../../../lib/law-api';
import { lawQuery, useRefetchWhenChanged } from '../../../lib/law-query';
import { invitationStateLabel, roleLabel } from './invitation-view';
import './pessoa-form.css';
import '../sistema.css';
import './users-workspace.css';
import { SubstitutesCard } from './substitutes-card';
import { dateLabel, identifier, useUnitAccess } from '../unit-access';

const situationColors = { active: 'var(--law-chart-status-good)', suspended: 'var(--law-chart-status-critical)' };

/**
 * Usuários (REI-713): porta de entrada de Gestão do Sistema. Quem acessa a unidade, a situação de
 * cada conta, o vínculo de CPF, os perfis atribuídos e as substituições de chefia. A definição dos
 * perfis e da matriz de permissões fica na tela Perfis.
 */
export function UsersWorkspace() {
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [linkingMember, setLinkingMember] = useState<LawUnitMemberView | null>(null);
  const [inspectedSubject, setInspectedSubject] = useState<string | null>(null);
  const [cpf, setCpf] = useState('');
  const [editingMember, setEditingMember] = useState<LawUnitMemberView | null>(null);
  const [editingCodes, setEditingCodes] = useState<string[]>([]);
  // REI-845: encerramento das sessões de alguém, com motivo obrigatório.
  const [revoking, setRevoking] = useState<LawUnitMemberView | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const { authorization, profiles, members, audit, failed, setFailed, canManage, refresh, retry } =
    useUnitAccess(Boolean(linkingMember || editingMember || saving));

  // Convidar e cadastrar (REI-727): só chefia e administrador; sem a ligação com o Cloud os botões ficam ocultos.
  const canInvite = Boolean(authorization?.permissions.includes('members.invite'));
  const invitationsQuery = useQuery({ ...lawQuery<LawInvitationList>('/authorization/invitations'), enabled: canInvite });
  const invitations = invitationsQuery.data ?? null;
  // Um convite aceito vira membro: quando a lista de membros muda, os convites são lidos de novo.
  useRefetchWhenChanged(members, () => (canInvite ? invitationsQuery.refetch() : undefined));
  const inviteEnabled = canInvite && invitations?.available === true;

  const normalizedSearch = search.trim().toLocaleLowerCase('pt-BR');
  const visibleMembers = useMemo(() => members.filter((member) => !normalizedSearch
    || `${member.displayName ?? ''} ${member.userIdentifier} ${member.profileName}`.toLocaleLowerCase('pt-BR').includes(normalizedSearch)),
  [members, normalizedSearch]);
  const inspected = members.find((member) => member.subject === inspectedSubject) ?? null;
  const inspectedAudit = inspected ? audit.filter((entry) => entry.resourceId === inspected.subject) : [];

  const suspendedCount = members.filter((member) => member.status === 'suspended').length;
  const activeCount = members.length - suspendedCount;
  const activeShare = percent(activeCount, members.length);
  const withoutCpfCount = members.filter((member) => !member.cpfLinked).length;

  function openProfileEditor(member: LawUnitMemberView) {
    setEditingMember(member);
    setEditingCodes((member.profiles ?? [{ profileCode: member.profileCode }]).map((profile) => profile.profileCode));
  }

  async function saveMemberProfiles(member: LawUnitMemberView, profileCodes: string[]) {
    try {
      await lawSend('PUT', `/authorization/members/${encodeURIComponent(member.subject)}/profiles`, { profileCodes });
      setEditingMember(null);
      await refresh();
      setNotice(`Perfis de ${member.displayName ?? identifier(member.subject)} atualizados e auditados.`);
    } catch (error) {
      if (error instanceof LawApiError && error.code === 'profile_leaves_many_sectors') {
        setNotice(`${member.displayName ?? identifier(member.subject)} atua em mais de um setor (${error.detail ?? 'vários'}). Só chefia e magistrado respondem por mais de um: tire a pessoa dos setores extras em Setores antes de trocar o perfil.`);
      } else {
        setNotice('Não foi possível alterar os perfis dessa conta. Mantenha ao menos um perfil.');
      }
    }
  }

  async function changeMemberStatus(member: LawUnitMemberView) {
    const nextStatus = member.status === 'active' ? 'suspended' : 'active';
    try {
      await lawSend('PATCH', `/authorization/members/${encodeURIComponent(member.subject)}/status`, { status: nextStatus });
      await refresh();
      setNotice(`Conta ${nextStatus === 'active' ? 'ativada' : 'suspensa'} e alteração auditada.`);
    } catch {
      setNotice('Não foi possível alterar a situação dessa conta.');
    }
  }

  async function revokeSessions(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!revoking || revokeReasonProblem(revokeReason)) return;
    setSaving(true);
    try {
      const response = await lawSend('POST', `/authorization/members/${encodeURIComponent(revoking.subject)}/sessions/revoke`, { reason: revokeReason.trim() });
      const { revoked } = (await response.json()) as { revoked: number };
      setNotice(revoked ? `${revoked} sessão(ões) encerrada(s). A pessoa foi avisada e a ação ficou na auditoria.` : 'A pessoa não tinha sessões abertas nesta unidade.');
      setRevoking(null);
      setRevokeReason('');
    } catch {
      setNotice('Não foi possível encerrar as sessões dessa pessoa.');
    } finally { setSaving(false); }
  }

  async function linkCpf(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!linkingMember || !canManage) return;
    setSaving(true);
    try {
      await lawSend('PUT', `/authorization/members/${encodeURIComponent(linkingMember.subject)}/identity`, { cpf });
      setNotice(`CPF de ${linkingMember.displayName ?? 'servidor'} vinculado e auditado.`);
      setLinkingMember(null);
      setCpf('');
      await refresh();
    } catch { setFailed(true); }
    finally { setSaving(false); }
  }

  const heading = <PageHeading title="Usuários" description="Quem acessa a unidade, com perfis, situação da conta e substituições."
    actions={inviteEnabled ? <div className="pf-header-actions">
      <Link className="fs-btn act-create" href="/sistema/usuarios/convidar">Convidar pessoa</Link>
      <Link className="fs-btn act-create" href="/sistema/usuarios/cadastrar">Cadastrar pessoa</Link>
    </div> : undefined} />;

  if (failed) {
    return <PageShell className="permissions-page perm-page">{heading}
      <p className="permissions-live-notice" role="alert">Não foi possível carregar os usuários desta unidade. Confira sua permissão de acesso e tente novamente.</p>
      <button className="fs-btn act-retry" type="button" onClick={retry}>Tentar novamente</button>
    </PageShell>;
  }

  return (
    <PageShell className="permissions-page perm-page">
      {heading}

      <section className="perm-kpis" aria-label="Resumo da unidade">
        <article className="perm-card perm-kpi" style={stagger(0)}>
          <span>Pessoas na unidade</span>
          <strong><Count value={members.length} /></strong>
          <small>contas cadastradas</small>
        </article>
        <article className="perm-card perm-kpi" style={stagger(1)}>
          <span>Contas ativas</span>
          <strong><Count value={activeCount} /></strong>
          <small>{activeShare}% do total</small>
        </article>
        <article className="perm-card perm-kpi perm-kpi--danger" style={stagger(2)}>
          <span>Contas suspensas</span>
          <strong><Count value={suspendedCount} /></strong>
          <small>sem acesso</small>
        </article>
        <article className="perm-card perm-kpi" style={stagger(3)}>
          <span>Sem CPF vinculado</span>
          <strong><Count value={withoutCpfCount} /></strong>
          <small>a vincular</small>
        </article>
      </section>

      <p className="perm-insight" role="note" style={stagger(4)}>
        <strong>Insight:</strong> {suspendedCount} de {members.length} contas estão suspensas e {withoutCpfCount} pessoas ainda não têm CPF vinculado; sem o vínculo, o login pelo Fokus Cloud não as reconhece.
      </p>

      <section className="perm-people-grid" aria-labelledby="people-list-title">
        <div className="perm-card">
          <div className="permissions-toolbar">
            <h2 id="people-list-title">Pessoas da unidade <span>{members.length}</span></h2>
            <label className="permissions-search"><Icon name="search" />
              <input aria-label="Buscar pessoas" type="search" placeholder="Buscar pessoas" value={search} onChange={(event) => setSearch(event.target.value)} />
            </label>
          </div>
          <DataTable className="permissions-table" scroll={{ className: 'permissions-table-scroll' }} rows={visibleMembers} getRowId={(member) => member.subject}
            rowClassName={(member) => (member.subject === inspectedSubject ? 'is-inspected' : undefined)} hidden={canManage ? [] : ['actions']}
            empty={members.length === 0 ? 'Nenhuma pessoa cadastrada nesta unidade.' : 'Nenhuma pessoa corresponde a essa busca.'} emptyClassName="permissions-empty"
            columns={[
              { id: 'person', header: 'Pessoa', cell: (member) => (
                <button type="button" className="perm4-person" aria-pressed={member.subject === inspectedSubject}
                  onClick={() => setInspectedSubject(member.subject === inspectedSubject ? null : member.subject)}>
                  <span className="person-avatar" aria-hidden="true">{(member.displayName ?? '?').split(' ').slice(0, 2).map((part) => part[0]).join('')}</span><strong>{member.displayName ?? 'Sem nome cadastrado'}</strong>
                </button>
              ) },
              { id: 'identifier', header: 'Identificador', className: 'muted-cell', cell: (member) => member.userIdentifier },
              { id: 'profiles', header: 'Perfis', className: 'perm-chips', cell: (member) => (member.profiles ?? [{ profileCode: member.profileCode, profileName: member.profileName, role: member.role }])
                .map((profile) => <span key={profile.profileCode} className={`perm-chip role-label role-label--${profile.role}`}>{profile.profileName}</span>) },
              { id: 'status', header: 'Situação', cell: (member) => <span className={`status-label${member.status === 'suspended' ? ' is-inactive' : ''}`}><span aria-hidden="true" />{member.status === 'active' ? 'Ativo' : 'Inativo'}</span> },
              { id: 'updated', header: 'Última alteração', className: 'muted-cell', cell: (member) => dateLabel(member.updatedAt) },
              { id: 'actions', header: 'Ações', hiddenHeader: true, className: 'perm-row-actions', cell: (member) => (
                <FloatingMenu label={`Mais ações para ${member.displayName ?? identifier(member.subject)}`} triggerClassName="perm-menu-trigger"
                  triggerContent={<Icon name="ellipsis" />} menuClassName="perm-menu" menuWidth={168}>
                  {({ close }) => <button className="fs-btn act-edit" type="button" role="menuitem" onClick={() => { close(); openProfileEditor(member); }}><Icon name="pencil" /> Editar perfil</button>}
                </FloatingMenu>
              ) },
            ]} />
        </div>

        {inspected && <aside className="perm-card perm4-panel" aria-label={`Dados de ${inspected.displayName ?? 'pessoa'}`}>
          <div className="perm4-panel__heading">
            <div><h3>{inspected.displayName ?? 'Sem nome cadastrado'}</h3><p className="task-muted">{inspected.userIdentifier}</p></div>
            <button type="button" className="perm4-panel__close" aria-label="Fechar painel" onClick={() => setInspectedSubject(null)}><Icon name="x" /></button>
          </div>
          <dl className="perm4-panel__facts">
            <div><dt>Perfil</dt><dd>{inspected.profileName}</dd></div>
            <div><dt>Situação</dt><dd>{inspected.status === 'active' ? 'Ativo' : 'Inativo'}</dd></div>
            <div><dt>CPF</dt><dd>{inspected.cpfLinked ? 'Vinculado' : 'Não vinculado'}</dd></div>
            <div><dt>Vínculo</dt><dd>{bondLabel(inspected.bondType)}</dd></div>
            {(() => {
              const validity = validityLabel(inspected.validUntil, todayOfUnit());
              return <div><dt>Validade</dt><dd className={validity.soon ? 'perm4-validity--soon' : undefined}>{validity.text}</dd></div>;
            })()}
            <div><dt>Última alteração</dt><dd>{dateLabel(inspected.updatedAt)}</dd></div>
          </dl>
          {canManage && <div className="perm4-panel__actions">
            <button type="button" className="fs-btn act-edit" onClick={() => { setLinkingMember(inspected); setCpf(''); }}>Vincular CPF</button>
            <button type="button" className={`fs-btn act-${inspected.status === 'active' ? 'interrupt' : 'confirm'}`} onClick={() => void changeMemberStatus(inspected)}>{inspected.status === 'active' ? 'Suspender' : 'Ativar'}</button>
            <button type="button" className="fs-btn act-interrupt" onClick={() => { setRevoking(inspected); setRevokeReason(''); }}>Encerrar sessões</button>
          </div>}
          {canManage && revoking?.subject === inspected.subject && (
            <form className="perm4-revoke" onSubmit={(event) => void revokeSessions(event)}>
              <label htmlFor="perm4-revoke-reason">Motivo do encerramento</label>
              <textarea id="perm4-revoke-reason" rows={3} maxLength={500} value={revokeReason} onChange={(event) => setRevokeReason(event.target.value)}
                aria-describedby="perm4-revoke-help" />
              <p id="perm4-revoke-help" className="task-muted">{revokeReasonProblem(revokeReason) ?? 'A pessoa recebe um aviso e precisa entrar de novo.'}</p>
              <div className="perm4-panel__actions">
                <button type="submit" className="fs-btn act-interrupt" disabled={saving || Boolean(revokeReasonProblem(revokeReason))}>Encerrar todas as sessões</button>
                <button type="button" className="fs-btn act-cancel" onClick={() => setRevoking(null)}>Cancelar</button>
              </div>
            </form>
          )}
          <h3 className="perm4-panel__subtitle">Alterações desta pessoa</h3>
          {inspectedAudit.length === 0
            ? <p className="task-muted">Nenhuma alteração registrada.</p>
            : <ul className="perm4-panel__audit">{inspectedAudit.map((entry, index) => <li key={`${entry.occurredAt}-${index}`}>
                <strong>{entry.action.replaceAll('.', ' ')}</strong> <span className="task-muted">{dateLabel(entry.occurredAt)} · por {identifier(entry.actorSubject)}</span>
              </li>)}</ul>}
        </aside>}
      </section>

      {invitations && invitations.items.length > 0 && <section className="perm-card pf-pending" aria-labelledby="pending-invites-title">
        <div className="permissions-toolbar"><h2 id="pending-invites-title">Convites pendentes <span>{invitations.items.length}</span></h2></div>
        <DataTable className="permissions-table" scroll={{ className: 'permissions-table-scroll' }} rows={invitations.items} getRowId={(invitation) => invitation.invitationId}
          columns={[
            { id: 'person', header: 'Pessoa', cell: (invitation) => <strong>{invitation.displayName ?? 'Conta existente no Fokus Cloud'}</strong> },
            { id: 'email', header: 'E-mail', className: 'muted-cell', cell: (invitation) => invitation.emailMasked },
            { id: 'profile', header: 'Perfil', cell: (invitation) => <span className={`perm-chip role-label role-label--${invitation.roleCode}`}>{roleLabel(invitation.roleCode)}</span> },
            { id: 'sent', header: 'Enviado', className: 'muted-cell', cell: (invitation) => `${dateLabel(invitation.createdAt)} · por ${members.find((member) => member.subject === invitation.invitedBySubject)?.displayName ?? identifier(invitation.invitedBySubject)}` },
            { id: 'state', header: 'Situação', cell: (invitation) => <span className={`status-label${invitation.state === 'expired' ? ' is-inactive' : ''}`}><span aria-hidden="true" />{invitationStateLabel(invitation.state)}</span> },
          ]} />
        <p className="permissions-form-note">A pessoa só ganha acesso depois de aceitar pelo e-mail. Convite vencido: envie outro pelo botão Convidar ou Cadastrar.</p>
      </section>}

      <section className="perm-charts perm-charts--single" aria-label="Indicadores da unidade">
        <article className="perm-card" style={stagger(5)} aria-labelledby="perm-situation-chart-title">
          <header className="perm-card__head">
            <div><h2 id="perm-situation-chart-title">Situação das contas</h2><p>Sobre {members.length} pessoas da unidade</p></div>
          </header>
          <div className="perm-donut">
            <svg viewBox="0 0 42 42" width="132" height="132" role="img" aria-label={`${activeShare}% das contas ativas`}>
              <circle cx="21" cy="21" r="15.9155" pathLength="100" className="perm-donut__track" />
              <circle cx="21" cy="21" r="15.9155" pathLength="100" fill="none" style={{ stroke: situationColors.active }}
                strokeDasharray={`${activeShare} ${100 - activeShare}`} transform="rotate(-90 21 21)" className="perm-donut__segment" />
              <circle cx="21" cy="21" r="15.9155" pathLength="100" fill="none" style={{ stroke: situationColors.suspended }}
                strokeDasharray={`${100 - activeShare} ${activeShare}`} strokeDashoffset={-activeShare} transform="rotate(-90 21 21)" className="perm-donut__segment" />
            </svg>
            <strong className="perm-donut__value">{activeShare}%</strong>
            <ul className="perm-legend">
              <li><i style={{ background: situationColors.active }} aria-hidden="true" />Ativas<b>{activeCount}</b></li>
              <li><i style={{ background: situationColors.suspended }} aria-hidden="true" />Suspensas<b>{suspendedCount}</b></li>
            </ul>
          </div>
        </article>
      </section>

      {authorization && <SubstitutesCard members={members} authorization={authorization} />}


      {notice && <p className="permissions-live-notice" role="status">{notice}<button type="button" aria-label="Fechar aviso" onClick={() => setNotice('')}><Icon name="x" /></button></p>}

      {editingMember && <Dialog placement="center" dismissOnBackdrop className="permissions-dialog perm-dialog law-panel" aria-labelledby="edit-profile-title" onDismiss={() => setEditingMember(null)}>
          <div className="permissions-dialog-heading"><div><h2 id="edit-profile-title">Editar perfil</h2><p>{editingMember.displayName ?? 'Servidor'} · as permissões são a união dos perfis marcados.</p></div>
            <button type="button" aria-label="Fechar" onClick={() => setEditingMember(null)}><Icon name="x" /></button></div>
          <fieldset className="perm-profile-options">
            <legend>Perfis</legend>
            {(profiles ?? []).map((profile) => <label key={profile.profileCode} className="perm-profile-option">
              <input type="checkbox" checked={editingCodes.includes(profile.profileCode)}
                onChange={(event) => setEditingCodes((current) => event.target.checked
                  ? [...current, profile.profileCode] : current.filter((code) => code !== profile.profileCode))} />
              <span>{profile.displayName}</span>
            </label>)}
          </fieldset>
          <div className="perm-dialog-actions">
            <button type="button" className="fs-btn act-cancel" onClick={() => setEditingMember(null)}>Cancelar</button>
            <button type="button" className="fs-btn act-confirm" disabled={editingCodes.length === 0}
              onClick={() => void saveMemberProfiles(editingMember, editingCodes)}>Salvar perfis</button>
          </div>
        </Dialog>}
      {linkingMember && <Dialog placement="center" dismissOnBackdrop className="permissions-dialog law-panel" aria-labelledby="link-cpf-title" onDismiss={() => setLinkingMember(null)}>
          <div className="permissions-dialog-heading"><div><h2 id="link-cpf-title">Vincular CPF</h2><p>{linkingMember.displayName ?? 'Servidor'} · o CPF será usado como identificador desta pessoa.</p></div>
            <button type="button" aria-label="Fechar" onClick={() => setLinkingMember(null)}><Icon name="x" /></button></div>
          <form onSubmit={(event) => void linkCpf(event)}>
            <Field className="permissions-field" label="CPF">{(control) => <input {...control} autoFocus required inputMode="numeric" autoComplete="off" maxLength={14} placeholder="000.000.000-00" value={cpf} onChange={(event) => setCpf(event.target.value)} />}</Field>
            <p className="permissions-form-note">O sistema valida os dígitos, guarda somente um identificador criptográfico e registra a alteração na auditoria.</p>
            <div className="permissions-form-actions"><button type="button" className="fs-btn act-cancel" onClick={() => setLinkingMember(null)}>Cancelar</button><button type="submit" className="fs-btn act-confirm" disabled={saving}>{saving ? 'Vinculando…' : 'Vincular CPF'}</button></div>
          </form>
        </Dialog>}
    </PageShell>
  );
}
