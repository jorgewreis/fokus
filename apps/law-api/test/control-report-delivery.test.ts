import { createServer, type AddressInfo, type Server } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { connectionFailure, readControlReportMailer, reportMessage, sendingFailure } from '../src/control-report-delivery.js';

const live = { LAW_MESSAGING_MODE: 'live', LAW_MESSAGING_COURT_AUTHORIZATION: 'confirmed', SMTP_HOST: '127.0.0.1', SMTP_FROM: 'Fokus Law <suporte@synthetic.test>' };
const failure = (fields: object) => Object.assign(new Error('texto do servidor'), fields);
const mail = { to: 'destino@synthetic.test', subject: 's', text: 't', messageId: '<1@synthetic.test>', filename: 'r.pdf', pdf: Buffer.from('%PDF-1.7') };

describe('envio da relação por e-mail', () => {
  let server: Server | undefined;
  afterEach(() => { server?.close(); server = undefined; });

  it('só existe no modo real, com servidor e remetente', () => {
    expect(readControlReportMailer(live)?.sender).toBe('suporte@synthetic.test');
    for (const env of [{}, { ...live, LAW_MESSAGING_MODE: 'simulated' }, { ...live, LAW_MESSAGING_COURT_AUTHORIZATION: '' }, { ...live, SMTP_HOST: '' }]) expect(readControlReportMailer(env)).toBeNull();
  });
  it('não entrega nada a um servidor sem conexão cifrada', async () => {
    const received: string[] = [];
    server = createServer((socket) => {
      socket.write('220 synthetic\r\n');
      socket.on('error', () => undefined);
      socket.on('data', (data) => { const line = String(data).trim(); received.push(line); socket.write(/^EHLO/.test(line) ? '250 synthetic\r\n' : /^STARTTLS/.test(line) ? '454 indisponivel\r\n' : '250 ok\r\n'); });
    });
    await new Promise<void>((resolve) => { server!.listen(0, '127.0.0.1', resolve); });
    const mailer = readControlReportMailer({ ...live, SMTP_PORT: String((server.address() as AddressInfo).port) })!;
    await expect(mailer.send(mail)).rejects.toMatchObject({ outcome: expect.not.stringMatching('unknown') as string });
    expect(received.join('\n')).not.toMatch(/MAIL FROM|RCPT TO|DATA/);
  });
  it('separa o que não saiu do que pode ter saído', () => {
    expect([connectionFailure(failure({ code: 'ETIMEDOUT' })), connectionFailure(failure({ code: 'EAUTH' }))].map((error) => [error.code, error.outcome])).toEqual([['smtp_timeout', 'retry'], ['smtp_auth', 'failed']]);
    const sending = [{ code: 'EMESSAGE', responseCode: 554 }, { code: 'EENVELOPE', responseCode: 451 }, { code: 'EENVELOPE' }, { code: 'ETIMEDOUT', command: 'CONN' }, { code: 'ECONNECTION', command: 'CONN' }, {}];
    expect(sending.map((fields) => sendingFailure(failure(fields)).outcome)).toEqual(['failed', 'retry', 'failed', 'unknown', 'unknown', 'unknown']);
    expect(sendingFailure(failure({})).message).not.toContain('texto do servidor');
  });
  it('escreve o e-mail sem nome da lista nem dado de processo', () => {
    const { subject, text } = reportMessage({ from: '2026-11-01', to: '2026-11-30', version: 2, rectifies: 1 }, 'Vara Sintética');
    expect(subject).toBe('Relação retificadora mensal: novembro de 2026 (Vara Sintética)');
    expect(text).toContain('Esta versão substitui a versão 1');
    expect(reportMessage({ from: '2026-11-02', to: '2026-11-30', version: 1, rectifies: null }, 'Vara Sintética').subject).toBe('Relação do período: 02/11/2026 a 30/11/2026 (Vara Sintética)');
  });
});
