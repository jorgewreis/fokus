'use client';

import { LAW_CONTROL_REPORT_COLUMNS, LAW_CONTROL_REPORT_KEEP_MONTHS, lawControlReportColumnLabels, type LawCompetenceCode } from '@fokus/contracts';
import { isCourtEmail } from '../../listas/control-lists-model';

export type ReportDraft = { enabled: boolean; recipient: string; email: string; day: string; columns: string[] };
const DAYS = Array.from({ length: 28 }, (_, index) => String(index + 1));

/** Relação em PDF: a quem se destina, quando é preparada e o que ela mostra. Só sai no arquivo o que estiver marcado aqui. */
export function ReportFields({ value, competences, fields, onChange }: { value: ReportDraft; competences: readonly LawCompetenceCode[]; fields: readonly { id: string; label: string }[]; onChange: (next: ReportDraft) => void }) {
  const set = (patch: Partial<ReportDraft>) => onChange({ ...value, ...patch });
  const labels = lawControlReportColumnLabels(competences);
  const columns = [...LAW_CONTROL_REPORT_COLUMNS.map((id) => ({ id: id as string, label: labels[id] })), ...fields];
  return (
    <fieldset>
      <legend>Relação em PDF</legend>
      <label className="cl-check"><input type="checkbox" checked={value.enabled} onChange={(event) => set({ enabled: event.target.checked })} /><span>Gerar relação para conferência da chefia</span></label>
      {value.enabled && <>
        <label className="cl-full">Destinatário, como aparece no PDF<input required maxLength={120} placeholder="Ex.: Cejusc" value={value.recipient} onChange={(event) => set({ recipient: event.target.value })} /></label>
        <label className="cl-full">E-mail do destinatário (opcional)<input type="email" maxLength={254} autoComplete="off" placeholder="Sem endereço, a aprovação não envia" value={value.email} onChange={(event) => set({ email: event.target.value })} /></label>
        {value.email.includes('@') && !isCourtEmail(value.email) && <p className="cl-warn">Este endereço não termina em .jus.br. Confirme se é o do destinatário: a relação leva dados pessoais.</p>}
        <label className="cl-full">Preparar a do mês anterior<select value={value.day} onChange={(event) => set({ day: event.target.value })}>
          <option value="">Só quando alguém pedir</option>
          {DAYS.map((day) => <option key={day} value={day}>Todo dia {day}</option>)}
        </select></label>
        <div role="group" aria-label="O que o PDF mostra" className="cl-checks">
          <p className="panel-note">O que o PDF mostra. Marque só o que o destinatário precisa receber.</p>
          {columns.map((column) => (
            <label key={column.id} className="cl-check"><input type="checkbox" checked={value.columns.includes(column.id)}
              onChange={(event) => set({ columns: event.target.checked ? [...value.columns, column.id] : value.columns.filter((id) => id !== column.id) })} /><span>{column.label}</span></label>
          ))}
        </div>
        <p className="panel-note">Uma coluna nova aparece aqui depois de salvar a lista. A relação reúne os registros pela data-base com que entraram. Com o endereço preenchido, ela é enviada quando a chefia aprova. O PDF fica guardado por {LAW_CONTROL_REPORT_KEEP_MONTHS} meses.</p>
      </>}
    </fieldset>
  );
}
