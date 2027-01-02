'use client';

import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Icon, LoadingState, PageHeading, PageShell } from '@fokus/ui';
import { LAW_NOTICE_CHANNELS, LAW_NOTICE_TYPE_LABELS, type LawMessageChannelState, type LawNoticeChannel, type LawNoticePreference, type LawNoticePreferenceType } from '@fokus/contracts';
import { lawSend } from '../../../lib/law-api';
import { lawQuery, lawQueryKey } from '../../../lib/law-query';
import { BELL_PATH, CHANNEL_LABELS, FREQUENCY_LABELS, nextFrequency, NOTICE_GROUPS } from '../../notice-bell-model';
import { EmailContactCard } from './email-contact-card';
import { CHANNELS_PATH } from './paths';
import { WhatsAppCards } from './whatsapp-cards';
import '../sistema.css';
import './notificacoes.css';

const PREFERENCES_PATH = '/me/notice-preferences';

/** Por que um canal ainda não recebe avisos. Os estados `ready` e `failed` não bloqueiam. */
const BLOCKED: Readonly<Partial<Record<LawMessageChannelState['state'], { cell: string; why: string }>>> = {
  not_configured: { cell: 'Indisponível', why: 'o envio por este canal ainda não está ligado' },
  no_contact: { cell: 'Sem contato', why: 'não há contato seu cadastrado' },
  unverified: { cell: 'Sem contato', why: 'seu contato ainda não foi verificado' },
  disabled: { cell: 'Sem contato', why: 'seu contato está desligado' },
};

/** Notificações: como cada aviso chega fora do sistema, em uma grade por canal. Cada pessoa ajusta só as suas (Jorge, 24/12/2026). */
export function NotificacoesWorkspace() {
  const preferences = useQuery(lawQuery<LawNoticePreference[]>(PREFERENCES_PATH));
  const channels = useQuery(lawQuery<LawMessageChannelState[]>(CHANNELS_PATH));
  const blockOf = (channel: LawNoticeChannel) => {
    const state = channels.data?.find((item) => item.channel === channel)?.state ?? 'not_configured';
    return BLOCKED[state];
  };
  const blocked = LAW_NOTICE_CHANNELS.flatMap((channel) => { const block = blockOf(channel); return block ? [{ channel, why: block.why }] : []; });
  const client = useQueryClient();
  const [status, setStatus] = useState<{ text: string; failed?: boolean } | null>(null);
  // Uma gravação por vez em cada célula: o segundo toque espera a resposta do primeiro.
  const saving = useRef(new Set<string>());
  const key = lawQueryKey(PREFERENCES_PATH);
  const valueOf = (type: LawNoticePreferenceType, channel: LawNoticeChannel) =>
    preferences.data?.find((item) => item.type === type && item.channel === channel)?.frequency ?? 'off';

  const put = (next: LawNoticePreference) => client.setQueryData<LawNoticePreference[]>(key, (current = []) =>
    [...current.filter((item) => item.type !== next.type || item.channel !== next.channel), next]);

  async function change(type: LawNoticePreferenceType, channel: LawNoticeChannel) {
    const cell = `${type}/${channel}`;
    if (saving.current.has(cell)) return;
    saving.current.add(cell);
    const before = valueOf(type, channel);
    const frequency = nextFrequency(type, before);
    const name = `${LAW_NOTICE_TYPE_LABELS[type]}, ${CHANNEL_LABELS[channel]}`;
    // A releitura em andamento traria o valor antigo por cima do novo.
    await client.cancelQueries({ queryKey: key });
    put({ type, channel, frequency });
    const response = await lawSend('PUT', PREFERENCES_PATH, { preferences: [{ type, channel, frequency }] }).catch(() => null);
    if (!response?.ok) put({ type, channel, frequency: before });
    setStatus(response?.ok ? { text: `${name}: ${FREQUENCY_LABELS[frequency].toLowerCase()}. Preferência salva.` } : { text: `${name}: não foi possível salvar. Tente de novo.`, failed: true });
    saving.current.delete(cell);
    // Com outra célula ainda gravando, a última a terminar relê.
    if (!saving.current.size) await client.invalidateQueries({ queryKey: key });
  }

  async function test() {
    const response = await lawSend('POST', '/notices/test').catch(() => null);
    setStatus(response?.ok ? { text: 'Aviso de teste enviado ao sino.' } : { text: 'Não foi possível enviar o aviso de teste. Tente de novo.', failed: true });
    await client.invalidateQueries({ queryKey: lawQueryKey(BELL_PATH) });
  }

  return (
    <PageShell>
      <PageHeading title="Notificações" description={channels.data?.every((channel) => channel.state === 'not_configured') ? 'Seus avisos aparecem no sino, no topo da tela. O envio para fora do sistema ainda não está disponível.'
        : 'Escolha como receber cada aviso fora do sistema. Toque em uma opção para trocar.'} />
      {(preferences.isPending || channels.isPending) && <LoadingState variant="lines" label="Carregando as preferências…" count={7} />}
      {((preferences.isError && !preferences.data) || (channels.isError && !channels.data)) && (
        <div role="alert"><p>Não foi possível carregar as preferências.</p><Button action="retry" onClick={() => { void preferences.refetch(); void channels.refetch(); }}>Tentar novamente</Button></div>
      )}
      {preferences.data && channels.data && (
        <>
          <EmailContactCard />
          <WhatsAppCards />
          <table className="notice-grid law-glass">
            <caption className="visually-hidden">Como receber cada tipo de aviso fora do sistema</caption>
            <thead><tr><th scope="col">Aviso</th>{LAW_NOTICE_CHANNELS.map((channel) => <th key={channel} scope="col">{blockOf(channel) && <Icon name="lock" size={13} />} {CHANNEL_LABELS[channel]}</th>)}</tr></thead>
            {NOTICE_GROUPS.map((group) => (
              <tbody key={group.title}>
                <tr className="notice-grid__group"><th scope="rowgroup" colSpan={LAW_NOTICE_CHANNELS.length + 1}>{group.title}</th></tr>
                {group.types.map((type) => (
                  <tr key={type}>
                    <th scope="row">{LAW_NOTICE_TYPE_LABELS[type]}</th>
                    {LAW_NOTICE_CHANNELS.map((channel) => {
                      const block = blockOf(channel);
                      if (block) {
                        return (
                          <td key={channel}>
                            <button type="button" className="notice-grid__cell is-blocked" disabled aria-label={`${LAW_NOTICE_TYPE_LABELS[type]} por ${CHANNEL_LABELS[channel]}: ${block.cell}`}>{block.cell}</button>
                          </td>
                        );
                      }
                      const frequency = valueOf(type, channel);
                      return (
                        <td key={channel}>
                          <button type="button" className={frequency === 'off' ? 'notice-grid__cell' : 'notice-grid__cell is-on'} onClick={() => void change(type, channel)}
                            aria-label={`${LAW_NOTICE_TYPE_LABELS[type]} por ${CHANNEL_LABELS[channel]}: ${FREQUENCY_LABELS[frequency]}. Trocar para ${FREQUENCY_LABELS[nextFrequency(type, frequency)]}`}>
                            {FREQUENCY_LABELS[frequency]}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
          <div className="notice-grid__foot">
            <div>
              {blocked.map(({ channel, why }) => <p key={channel}><strong>{CHANNEL_LABELS[channel]}:</strong> {why}.</p>)}
              <p>O sino mostra os avisos de qualquer forma.</p>
            </div>
            <Button action="open" onClick={() => void test()}>Enviar aviso de teste</Button>
          </div>
          <p className={status?.failed ? 'notice-grid__status panel-error' : 'notice-grid__status'} role="status">{status?.text}</p>
        </>
      )}
    </PageShell>
  );
}
