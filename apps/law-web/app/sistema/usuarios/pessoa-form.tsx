'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { Field, PageHeading, PageShell } from '@fokus/ui';
import { LawApiError, lawGet, lawSend, type LawInvitationList } from '../../../lib/law-api';
import { useLawSession } from '../../session-context';
import '../sistema.css';
import './pessoa-form.css';
import {
  availableRoles, describeInvitationError, isValidCpf, isValidEmail, maskCpf, roleHints, roleLabel, type InvitableRole, type InvitationMode,
} from './invitation-view';

type Access = { state: 'loading' } | { state: 'denied' } | { state: 'unavailable' } | { state: 'failed' } | { state: 'ready'; roles: InvitableRole[] };

const copy: Record<InvitationMode, { title: string; description: string; submit: string; sending: string; success: string }> = {
  invite: {
    title: 'Convidar pessoa',
    description: 'Para quem já tem conta no Fokus Cloud: informe o e-mail da conta e o perfil na unidade. A pessoa aceita o vínculo pelo e-mail.',
    submit: 'Enviar convite', sending: 'Enviando…', success: 'Convite enviado',
  },
  register: {
    title: 'Cadastrar pessoa',
    description: 'Para quem ainda não tem conta: o Fokus Cloud cria o acesso e envia um e-mail para a pessoa definir a senha.',
    submit: 'Cadastrar e enviar e-mail', sending: 'Cadastrando…', success: 'Pessoa cadastrada',
  },
};

/**
 * Convidar e cadastrar pessoas (REI-727). As duas telas são o mesmo formulário com campos diferentes. O Law só pede ao
 * Fokus Cloud: CPF, senha e 2FA continuam do Cloud, e o CPF digitado aqui não é guardado.
 */
export function PessoaForm({ mode }: { mode: InvitationMode }) {
  const text = copy[mode];
  const [access, setAccess] = useState<Access>({ state: 'loading' });
  // A autorização vem da sessão, já lida ao abrir a página (no servidor, quando possível).
  const { authorization } = useLawSession();
  const [name, setName] = useState('');
  const [cpf, setCpf] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<InvitableRole>('server');
  const [touched, setTouched] = useState(false);
  // Campos já visitados: a mensagem aparece ao sair do campo (blur), sem esperar o envio.
  const [visited, setVisited] = useState({ name: false, cpf: false, email: false });
  const visit = (field: 'name' | 'cpf' | 'email') => setVisited((current) => ({ ...current, [field]: true }));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<{ email: string } | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        // Sem a permissão de convidar, nem pergunta pelos convites.
        if (!authorization?.permissions.includes('members.invite')) { setAccess({ state: 'denied' }); return; }
        const invitations = await lawGet<LawInvitationList>('/authorization/invitations');
        if (!active) return;
        if (!invitations.available) setAccess({ state: 'unavailable' });
        else setAccess({ state: 'ready', roles: availableRoles(authorization.role) });
      } catch (failure) {
        if (active) setAccess(failure instanceof LawApiError && failure.status === 403 ? { state: 'denied' } : { state: 'failed' });
      }
    })();
    return () => { active = false; };
  }, [authorization]);

  const nameOk = mode === 'invite' || name.trim().length >= 3;
  const cpfOk = mode === 'invite' || isValidCpf(cpf);
  const emailOk = isValidEmail(email);
  const showName = (touched || visited.name) && !nameOk;
  const showCpf = (touched || visited.cpf) && !cpfOk;
  const showEmail = (touched || visited.email) && !emailOk;
  const valid = nameOk && cpfOk && emailOk;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTouched(true);
    setError('');
    if (!valid || sending) return;
    setSending(true);
    try {
      if (mode === 'register') await lawSend('POST', '/authorization/registrations', { name: name.trim(), cpf: cpf.replace(/\D/g, ''), email: email.trim(), role });
      else await lawSend('POST', '/authorization/invitations', { email: email.trim(), role });
      setDone({ email: email.trim() });
      setName(''); setCpf(''); setEmail(''); setTouched(false); setVisited({ name: false, cpf: false, email: false });
    } catch (failure) {
      setError(describeInvitationError(failure, mode));
    } finally { setSending(false); }
  }

  const heading = <PageHeading title={text.title} description={text.description}
    actions={<Link className="fs-btn pf-link" href="/sistema/usuarios">Voltar para Usuários</Link>} />;

  if (access.state !== 'ready') {
    const message = {
      loading: 'Carregando…',
      denied: 'Você não tem permissão para convidar ou cadastrar pessoas. Esta ação é da chefia e do administrador da unidade.',
      unavailable: 'O convite pelo Law ainda não foi ativado neste ambiente. Peça ao administrador do sistema para configurar a ligação com o Fokus Cloud.',
      failed: 'Não foi possível carregar esta página. Confira sua conexão e tente novamente.',
    }[access.state];
    return <PageShell className="permissions-page perm-page">{heading}
      <p className="pf-alert" role={access.state === 'loading' ? 'status' : 'alert'}>{message}</p>
    </PageShell>;
  }

  if (done) {
    return <PageShell className="permissions-page perm-page">{heading}
      <section className="perm-card pf-card pf-done" role="status" aria-live="polite">
        <h2>{text.success}</h2>
        <p>Enviamos um e-mail para <strong>{done.email}</strong>. O link vale por 1 dia. {mode === 'register'
          ? 'A pessoa define a senha e configura o segundo fator (2FA) no primeiro acesso.'
          : 'A pessoa aceita o vínculo com a unidade e passa a aparecer em Usuários.'} Até lá ela aparece como convite pendente, sem acesso.</p>
        <div className="pf-actions">
          <button type="button" className="fs-btn" onClick={() => setDone(null)}>{mode === 'register' ? 'Cadastrar outra pessoa' : 'Convidar outra pessoa'}</button>
          <Link className="fs-btn fs-btn-primary pf-link" href="/sistema/usuarios">Ver convites em Usuários</Link>
        </div>
      </section>
    </PageShell>;
  }

  return (
    <PageShell className="permissions-page perm-page">
      {heading}
      <form className="perm-card pf-card" onSubmit={(event) => void submit(event)} noValidate aria-label={text.title}>
        {mode === 'register' && <>
          <Field className="permissions-field" label="Nome completo" errorClassName="pf-error" announceError error={showName && 'Informe o nome completo.'}>
            {(control) => <input {...control} required autoComplete="off" maxLength={255} value={name} onChange={(event) => setName(event.target.value)} onBlur={() => visit('name')} />}
          </Field>
          <Field className="permissions-field" label="CPF" errorClassName="pf-error" announceError
            error={showCpf && (cpf.trim() ? 'Esse CPF não é válido. Confira os números.' : 'Informe o CPF.')}>
            {(control) => <input {...control} required inputMode="numeric" autoComplete="off" maxLength={14} placeholder="000.000.000-00" value={cpf}
              onChange={(event) => setCpf(maskCpf(event.target.value))} onBlur={() => visit('cpf')} />}
          </Field>
        </>}
        <Field className="permissions-field" label="E-mail" errorClassName="pf-error" announceError
          error={showEmail && (email.trim() ? 'Esse e-mail não é válido. Confira o endereço.' : 'Informe o e-mail.')}>
          {(control) => <input {...control} required type="email" autoComplete="off" maxLength={255} placeholder="pessoa@exemplo.com.br" value={email}
            onChange={(event) => setEmail(event.target.value)} onBlur={() => visit('email')} />}
        </Field>
        <Field className="permissions-field" label="Perfil na unidade" hintClassName="pf-hint"
          hint={`${roleHints[role]} Perfis personalizados e a Magistrada são atribuídos depois, em Usuários.`}>
          {(control) => (
            <select {...control} value={role} onChange={(event) => setRole(event.target.value as InvitableRole)}>
              {access.roles.map((option) => <option key={option} value={option}>{roleLabel(option)}</option>)}
            </select>
          )}
        </Field>
        {error && <p className="pf-alert" role="alert">{error}</p>}
        <div className="pf-actions">
          <Link className="fs-btn pf-link" href="/sistema/usuarios">Cancelar</Link>
          <button type="submit" className="fs-btn fs-btn-primary" disabled={sending} aria-busy={sending}>{sending ? text.sending : text.submit}</button>
        </div>
      </form>
    </PageShell>
  );
}
