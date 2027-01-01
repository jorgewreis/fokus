'use client';

import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LAW_NOTICE_CONTACT_CODE_MINUTES, type LawNoticeContact } from '@fokus/contracts';
import { Button, Field } from '@fokus/ui';
import { LawApiError, lawSend } from '../../../lib/law-api';
import { lawQuery, lawQueryKey } from '../../../lib/law-query';
import { CHANNELS_PATH } from './paths';

const PATH = '/me/notice-contact';

const FAILURES: Readonly<Record<string, string>> = {
  contact_code_invalid: 'Este código não confere. Veja o e-mail mais recente e digite de novo.',
  contact_code_expired: 'Este código não vale mais. Peça outro.',
  contact_code_too_soon: 'Espere um minuto antes de pedir outro código.',
  contact_code_limit: 'O limite de códigos de hoje, seu ou deste endereço, acabou. Tente de novo amanhã.',
  contact_code_not_sent: 'O e-mail com o código não saiu. Confira o endereço e tente de novo.',
  account_email_unknown: 'O e-mail do seu cadastro ainda não chegou ao Law. Saia e entre de novo.',
  channel_unavailable: 'O envio de e-mail do Law está desligado no momento.',
  permission_denied: 'O acesso de suporte não muda o e-mail de ninguém.',
  request_validation_failed: 'Confira o que você digitou.',
};
const failureText = (failure: unknown) => (failure instanceof LawApiError ? FAILURES[failure.code] : undefined) ?? 'Não foi possível concluir. Tente de novo.';

/**
 * E-mail em que a pessoa recebe os avisos. É o do cadastro (Jorge, 01/01/2027), sem nada a digitar; quem prefere outro o informa e confirma com
 * o código enviado a ele (30/12/2026). O pedido em andamento vem
 * do servidor: quem sai para ler o e-mail no celular volta e encontra o campo do código, mesmo que a página tenha recarregado.
 */
export function EmailContactCard() {
  const query = useQuery(lawQuery<LawNoticeContact>(PATH));
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const view = query.data;
  // Sem envio de e-mail, a grade já diz que o canal está indisponível.
  if (!view?.available) return null;
  const { email, pending, account = null, source = null } = view;
  const useAccount = () => void send('POST', `${PATH}/account`, undefined, 'Os avisos vão para o e-mail do seu cadastro.');
  const edit = () => { setEditing(true); setError(''); setNotice(''); };

  async function send(method: 'POST' | 'DELETE', path: string, body: unknown, done: string) {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const next = await (await lawSend(method, path, body)).json() as LawNoticeContact;
      client.setQueryData(lawQueryKey(PATH), next);
      setCode(''); setEditing(false); setNotice(done);
      if (!next.pending) setAddress('');
      await client.invalidateQueries({ queryKey: lawQueryKey(CHANNELS_PATH) });
    } catch (failure) {
      setError(failureText(failure));
      // O código venceu ou acabaram as tentativas: a tela relê e volta ao campo do endereço, já preenchido.
      if (failure instanceof LawApiError && failure.code === 'contact_code_expired') {
        setAddress(pending?.address ?? ''); setCode(''); setEditing(true);
        await client.invalidateQueries({ queryKey: lawQueryKey(PATH) });
      }
    } finally { setBusy(false); }
  }
  const request = (to: string) => send('POST', PATH, { address: to }, `Código enviado para ${to}. Se não aparecer, olhe também o spam.`);
  const submitAddress = (event: FormEvent) => { event.preventDefault(); void request(address.trim().toLowerCase()); };
  const submitCode = (event: FormEvent) => { event.preventDefault(); void send('POST', `${PATH}/verify`, { code: code.replace(/\D/g, '') }, 'E-mail confirmado. Escolha na coluna E-mail da tabela quais avisos quer receber.'); };

  return (
    <section className="perm-card notice-contact" aria-labelledby="notice-contact-title">
      <h2 id="notice-contact-title">Seu e-mail para os avisos</h2>
      {pending && !editing ? (
        <form onSubmit={submitCode} aria-label="Confirmar o e-mail">
          <p>Digite o código de 6 números enviado para <strong>{pending.address}</strong>. Ele vale por {LAW_NOTICE_CONTACT_CODE_MINUTES} minutos.</p>
          <Field className="permissions-field" label="Código" error={error} announceError>{(control) => (
            <input {...control} className="notice-contact__code" inputMode="numeric" autoComplete="one-time-code" required maxLength={9} value={code} onChange={(event) => { setCode(event.target.value); setError(''); }} />
          )}</Field>
          <div className="permissions-form-actions">
            <Button action="cancel" isDisabled={busy} onClick={() => void send('DELETE', `${PATH}/pending`, undefined, 'Pedido cancelado.')}>Cancelar</Button>
            <Button action="retry" isDisabled={busy} onClick={() => void request(pending.address)}>Enviar outro código</Button>
            <Button action="confirm" type="submit" isDisabled={busy || code.replace(/\D/g, '').length !== 6}>Confirmar</Button>
          </div>
        </form>
      ) : email && !editing ? (
        <div className="notice-contact__current">
          <p>Os avisos por e-mail vão para <strong>{email}</strong>{source === 'account' ? ', o e-mail do seu cadastro' : ''}.</p>
          {error && <p className="panel-error" role="alert">{error}</p>}
          <div className="permissions-form-actions">
            <Button action="delete" isDisabled={busy} onClick={() => void send('DELETE', PATH, undefined, 'E-mail retirado. Os avisos continuam no sino.')}>Retirar</Button>
            {source === 'typed' && account && <Button action="retry" isDisabled={busy} onClick={useAccount}>Usar o do cadastro</Button>}
            <Button action="edit" isDisabled={busy} onClick={edit}>{source === 'account' ? 'Usar outro' : 'Trocar'}</Button>
          </div>
        </div>
      ) : account && !editing ? (
        <div className="notice-contact__current">
          <p>Você retirou o e-mail: os avisos chegam só no sino.</p>
          {error && <p className="panel-error" role="alert">{error}</p>}
          <div className="permissions-form-actions">
            <Button action="edit" isDisabled={busy} onClick={edit}>Usar outro</Button>
            <Button action="confirm" isDisabled={busy} onClick={useAccount}>Usar o do cadastro ({account})</Button>
          </div>
        </div>
      ) : (<>
        {!account && !editing && <p>Para usar o e-mail do seu cadastro, saia do Law e entre de novo: ele vem sozinho, sem código.</p>}
        <form onSubmit={submitAddress} aria-label="Informar o e-mail">
          <Field className="permissions-field" label="E-mail" error={error} announceError
            hint={email ? `Até você confirmar o novo, os avisos continuam indo para ${email}.` : 'Você recebe um código neste endereço para confirmar que ele é seu.'}>{(control) => (
            <input {...control} type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} required maxLength={254} value={address} onChange={(event) => { setAddress(event.target.value); setError(''); }} />
          )}</Field>
          <div className="permissions-form-actions">
            {editing && <Button action="cancel" isDisabled={busy} onClick={() => { setEditing(false); setError(''); }}>Cancelar</Button>}
            <Button action="advance" type="submit" isDisabled={busy || !address.trim()}>Enviar código</Button>
          </div>
        </form>
      </>)}
      <p className="notice-contact__status" role="status">{notice}</p>
    </section>
  );
}
