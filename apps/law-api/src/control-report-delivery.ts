import { createHash } from 'node:crypto';
import type { LawSession } from '@fokus/auth';
import { LAW_CONTROL_REPORT_KEEP_MONTHS } from '@fokus/contracts';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import nodemailer from 'nodemailer';
import { recordAudit } from './audit-log.js';
import { classifyEmailFailure, readMessagingConfig } from './channels.js';
import { reportFileName, reportTitle } from './control-report-pdf.js';
import { isMonthly, REPORT_SUBJECT, REPORT_SYSTEM_NAME, type ControlReportRoutine } from './control-reports.js';
import { retryingDeadlock } from './deadlock-retry.js';
import { systemActor } from './unit-calendar.js';

/**
 * Envio das relações aprovadas e fim da guarda do PDF (Jorge, 27/12/2026). A aprovação só põe a versão na fila; quem envia é esta rotina, com o
 * arquivo conferido, byte a byte. Se não der para saber se o e-mail saiu, ela não repete: avisa a chefia, que decide.
 */
export type ReportMail = { to: string; subject: string; text: string; messageId: string; filename: string; pdf: Buffer };
/** `sender`: endereço que a tela mostra a quem aprova. */
export type ControlReportMailer = { sender: string; send(mail: ReportMail): Promise<void> };
/** `retry`: não saiu, e vale tentar de novo. `failed`: não saiu, e repetir não adianta. `unknown`: pode ter saído. */
export class ReportMailError extends Error {
  constructor(readonly code: string, readonly outcome: 'retry' | 'failed' | 'unknown') { super(`control_report_mail_${code}`); }
}

const responseOf = (error: unknown) => Number((error as { responseCode?: unknown } | null)?.responseCode ?? 0);
const codeOf = (error: unknown) => String((error as { code?: unknown } | null)?.code ?? '');

/** Falha antes de a mensagem começar a sair: nada foi enviado. */
export function connectionFailure(error: unknown): ReportMailError {
  const code = classifyEmailFailure(error);
  return new ReportMailError(code, code === 'smtp_auth' || code === 'smtp_tls' ? 'failed' : 'retry');
}
/** Falha durante o envio. Só a recusa expressa do servidor garante que a mensagem não saiu. */
export function sendingFailure(error: unknown): ReportMailError {
  const response = responseOf(error);
  const code = classifyEmailFailure(error);
  if (response >= 500) return new ReportMailError(code, 'failed');
  if (response >= 400) return new ReportMailError(code, 'retry');
  if (['EENVELOPE', 'EAUTH', 'ETLS', 'EDNS'].includes(codeOf(error))) return new ReportMailError(code, 'failed');
  return new ReportMailError(code, 'unknown');
}

/** O e-mail do Law no modo real; sem ele, nulo, e a tela avisa que a aprovação não envia. A conexão é sempre cifrada. */
export function readControlReportMailer(env: NodeJS.ProcessEnv): ControlReportMailer | null {
  const config = readMessagingConfig(env);
  if (config.mode !== 'live' || !config.adapters.email || !env.SMTP_HOST || !env.SMTP_FROM) return null;
  const from = env.SMTP_FROM;
  const port = Number(env.SMTP_PORT ?? 465);
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST, port, secure: port === 465, requireTLS: port !== 465, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 60_000,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD ?? '' } : undefined, disableFileAccess: true, disableUrlAccess: true,
  });
  return {
    sender: /<([^<>]+)>/.exec(from)?.[1]?.trim() ?? from.trim(),
    async send({ to, subject, text, messageId, filename, pdf }) {
      // Conecta e se identifica antes: uma falha aqui é certeza de que nada saiu.
      try { await transport.verify(); } catch (error) { throw connectionFailure(error); }
      try {
        await transport.sendMail({ from, replyTo: env.SMTP_REPLY_TO || undefined, to, subject, text, messageId, attachments: [{ filename, content: pdf, contentType: 'application/pdf' }] });
      } catch (error) { throw sendingFailure(error); }
    },
  };
}

type Period = { from: string; to: string; version: number; rectifies: number | null };
const day = (value: string) => value.split('-').reverse().join('/');
/** Assunto e texto não trazem nome, número de processo nem o nome da lista, que pode dizer do que se trata. */
export function reportMessage({ from, to, version, rectifies }: Period, unitName: string): { subject: string; text: string } {
  const monthly = isMonthly(from, to);
  const period = monthly ? new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${from}T12:00:00Z`)) : `${day(from)} a ${day(to)}`;
  return {
    subject: `${reportTitle({ monthly, rectifies })}: ${period} (${unitName})`,
    text: ['Prezados,', '', `Segue, em anexo, a ${reportTitle({ monthly, rectifies }).toLowerCase()} da unidade ${unitName}, referente a ${period}, versão ${version}.`,
      ...(rectifies === null ? [] : [`Esta versão substitui a versão ${rectifies}, enviada ou entregue antes.`]), '',
      'O arquivo contém dados pessoais e pode tratar de processo em segredo de justiça. O uso é restrito ao destinatário. Se você recebeu esta mensagem por engano, apague-a e avise pela resposta a este e-mail.', '',
      'Mensagem enviada pelo Fokus Law depois da conferência da chefia da unidade.'].join('\n'),
  };
}

/** Espera antes de cada nova tentativa, em minutos. Depois da última, a relação fica como não enviada. */
const RETRY_MINUTES = [5, 15, 60, 240];
/** Mais que o maior tempo de um envio: a que ficou presa foi interrompida no meio. */
const STUCK_MINUTES = 15;
/** Uma versão mais nova do mesmo período foi aprovada antes de esta sair. Não pede aviso: é o que a chefia quis. */
const SUPERSEDED = 'superseded';
type Unit = { organizationId: string; unitId: string };
type Queued = RowDataPacket & Unit & Period & { id: string; listId: string; attempts: number };

export class ControlReportCourier {
  constructor(private readonly pool: Pool, private readonly routine: Pick<ControlReportRoutine, 'notify'>, private readonly mailer: ControlReportMailer | null, private readonly now: () => Date = () => new Date()) {}

  /** Envia o que está na fila e devolve quantas saíram. Cada versão é reservada antes: dois servidores não a enviam em dobro. */
  async deliver(): Promise<number> {
    await this.interrupted();
    if (!this.mailer) return 0;
    const [rows] = await this.pool.execute<Queued[]>(`SELECT ${queuedColumns} FROM law_control_list_reports AS rp JOIN law_units AS u ON u.organization_id = rp.organization_id AND u.unit_id = rp.unit_id AND u.status = 'active'
      WHERE rp.delivery_status = 'queued' AND rp.delivery_at <= ? ORDER BY rp.delivery_at LIMIT 20`, [this.now()]);
    let sent = 0;
    for (const row of rows) if (await this.send(row, this.mailer)) sent += 1;
    return sent;
  }

  private async send(row: Queued, mailer: ControlReportMailer): Promise<boolean> {
    const key = [row.organizationId, row.unitId, row.id];
    // A tentativa e a hora lidas entram na condição: outro servidor pode ter tentado e reagendado nesse meio-tempo.
    const [claimed] = await this.pool.execute<ResultSetHeader>(`UPDATE law_control_list_reports SET delivery_status = 'sending', delivery_attempts = delivery_attempts + 1, delivery_at = ?, delivery_code = NULL
      WHERE organization_id = ? AND unit_id = ? AND report_id = ? AND delivery_status = 'queued' AND delivery_attempts = ? AND delivery_at <= ?`, [this.now(), ...key, row.attempts, this.now()]);
    if (claimed.affectedRows !== 1) return false;
    // Conferido já com a versão reservada, em toda tentativa: aprovada a retificadora, a anterior não sai mais.
    if (await this.superseded(row)) { await this.finish(row, 'failed', SUPERSEDED); return false; }
    const attempt = row.attempts + 1;
    let failure: ReportMailError | null = null;
    try {
      const [[file]] = await this.pool.execute<Array<RowDataPacket & { pdf: Buffer | null; pdfHash: string; email: string; unitName: string }>>(`SELECT rp.pdf, rp.pdf_hash AS pdfHash, rp.recipient_email AS email, u.display_name AS unitName
        FROM law_control_list_reports AS rp JOIN law_units AS u ON u.organization_id = rp.organization_id AND u.unit_id = rp.unit_id WHERE rp.organization_id = ? AND rp.unit_id = ? AND rp.report_id = ?`, key);
      if (!file?.pdf || createHash('sha256').update(file.pdf).digest('hex') !== file.pdfHash) throw new ReportMailError('file_mismatch', 'failed');
      await mailer.send({ to: file.email, ...reportMessage(row, file.unitName), messageId: `<control-report-${row.id}@${mailer.sender.split('@')[1] ?? 'fokus'}>`, filename: reportFileName(row), pdf: file.pdf });
    } catch (error) { failure = error instanceof ReportMailError ? error : new ReportMailError('internal', 'unknown'); }
    if (!failure) {
      await this.finish(row, 'sent', null);
      return true;
    }
    const wait = failure.outcome === 'retry' ? RETRY_MINUTES[attempt - 1] : undefined;
    if (wait !== undefined) {
      await this.pool.execute(`UPDATE law_control_list_reports SET delivery_status = 'queued', delivery_at = ?, delivery_code = ? WHERE organization_id = ? AND unit_id = ? AND report_id = ? AND delivery_status = 'sending'`,
        [new Date(this.now().getTime() + wait * 60_000), failure.code, ...key]);
    } else await this.finish(row, failure.outcome === 'unknown' ? 'unknown' : 'failed', failure.code);
    return false;
  }

  private async superseded(row: Queued): Promise<boolean> {
    const [newer] = await this.pool.execute<RowDataPacket[]>(`SELECT 1 FROM law_control_list_reports WHERE organization_id = ? AND unit_id = ? AND list_id = ? AND period_from = ? AND period_to = ? AND version > ? AND status = 'approved' LIMIT 1`,
      [row.organizationId, row.unitId, row.listId, row.from, row.to, row.version]);
    return newer.length > 0;
  }

  /** Servidor reiniciado no meio do envio: não se sabe se saiu. */
  private async interrupted(): Promise<void> {
    const [rows] = await this.pool.execute<Queued[]>(`SELECT ${queuedColumns} FROM law_control_list_reports AS rp WHERE rp.delivery_status = 'sending' AND rp.delivery_at < ?`, [new Date(this.now().getTime() - STUCK_MINUTES * 60_000)]);
    for (const row of rows) await this.finish(row, 'unknown', 'interrupted');
  }

  /** Situação, auditoria e aviso na mesma transação: se ela falhar, a versão continua em envio e vira dúvida para a chefia, nunca um envio sem registro. */
  private finish(row: Queued, status: 'sent' | 'failed' | 'unknown', code: string | null): Promise<boolean> {
    return this.transaction(async (connection) => {
      const [updated] = await connection.execute<ResultSetHeader>(`UPDATE law_control_list_reports SET delivery_status = ?, delivery_code = ?, sent_at = ? WHERE organization_id = ? AND unit_id = ? AND report_id = ? AND delivery_status = 'sending'`,
        [status, code, status === 'sent' ? this.now() : null, row.organizationId, row.unitId, row.id]);
      if (updated.affectedRows !== 1) return false;
      await this.audit(connection, row, status === 'sent' ? 'sent' : status === 'failed' ? 'send_failed' : 'send_unconfirmed', code ? { code } : {});
      if (status !== 'sent' && code !== SUPERSEDED) {
        await this.routine.notify(connection, row, row.listId, status === 'failed' ? 'Uma relação de lista de controle aprovada não foi enviada.' : 'Não foi possível confirmar o envio de uma relação de lista de controle.',
          `control-report-mail:${row.id}:${this.now().getTime()}`);
      }
      return true;
    });
  }

  /** Apaga o PDF aprovado três meses depois do envio ou, sem envio, da aprovação. O registro da relação fica. */
  async expire(): Promise<number> {
    const [rows] = await this.pool.execute<Queued[]>(`SELECT ${queuedColumns} FROM law_control_list_reports AS rp WHERE ${EXPIRED} LIMIT 500`, [this.now()]);
    let expired = 0;
    for (const row of rows) {
      const done = await this.transaction(async (connection) => {
        const [updated] = await connection.execute<ResultSetHeader>(`UPDATE law_control_list_reports AS rp SET rp.pdf = NULL, rp.pdf_expired_at = ? WHERE rp.organization_id = ? AND rp.unit_id = ? AND rp.report_id = ? AND ${EXPIRED}`,
          [this.now(), row.organizationId, row.unitId, row.id, this.now()]);
        if (updated.affectedRows !== 1) return false;
        await this.audit(connection, row, 'expired', {});
        return true;
      });
      if (done) expired += 1;
    }
    return expired;
  }

  private transaction<T>(work: (connection: PoolConnection) => Promise<T>): Promise<T> {
    return retryingDeadlock(async () => {
      const connection = await this.pool.getConnection();
      try {
        await connection.beginTransaction();
        const result = await work(connection);
        await connection.commit();
        return result;
      } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
    });
  }

  private async audit(connection: PoolConnection, row: Queued, action: string, extra: Record<string, unknown>): Promise<void> {
    const actor = await systemActor(connection, row, REPORT_SUBJECT, REPORT_SYSTEM_NAME);
    await recordAudit(connection, { issuer: actor.issuer, subject: actor.subject, tenant: { organizationId: row.organizationId, unitId: row.unitId } } as LawSession,
      { action: `work.control_report.${action}`, resourceType: 'control_report', resourceId: row.id, data: { listId: row.listId, version: row.version, ...extra } });
  }
}

const queuedColumns = `rp.organization_id AS organizationId, rp.unit_id AS unitId, rp.report_id AS id, rp.list_id AS listId, rp.delivery_attempts AS attempts, DATE_FORMAT(rp.period_from, '%Y-%m-%d') AS \`from\`,
  DATE_FORMAT(rp.period_to, '%Y-%m-%d') AS \`to\`, rp.version, rp.rectifies_version AS rectifies`;
const EXPIRED = `rp.status = 'approved' AND rp.pdf IS NOT NULL AND (rp.delivery_status IS NULL OR rp.delivery_status NOT IN ('queued', 'sending')) AND COALESCE(rp.sent_at, rp.decided_at) < DATE_SUB(?, INTERVAL ${LAW_CONTROL_REPORT_KEEP_MONTHS} MONTH)`;
