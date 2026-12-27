'use client';

import { LAW_CONTROL_REPORT_COLUMNS, LAW_CONTROL_REPORT_COLUMN_LABELS } from '@fokus/contracts';

export type ReportDraft = { enabled: boolean; recipient: string; day: string; columns: string[] };
const DAYS = Array.from({ length: 28 }, (_, index) => String(index + 1));

/** Relação em PDF: a quem se destina, quando é preparada e o que ela mostra. Só sai no arquivo o que estiver marcado aqui. */
export function ReportFields({ value, fields, onChange }: { value: ReportDraft; fields: readonly { id: string; label: string }[]; onChange: (next: ReportDraft) => void }) {
  const set = (patch: Partial<ReportDraft>) => onChange({ ...value, ...patch });
  const columns = [...LAW_CONTROL_REPORT_COLUMNS.map((id) => ({ id: id as string, label: LAW_CONTROL_REPORT_COLUMN_LABELS[id] })), ...fields];
  return (
    <fieldset>
      <legend>Relação em PDF</legend>
      <label className="cl-check"><input type="checkbox" checked={value.enabled} onChange={(event) => set({ enabled: event.target.checked })} /><span>Gerar relação para conferência da chefia</span></label>
      {value.enabled && <>
        <label className="cl-full">Destinatário, como aparece no PDF<input required maxLength={120} placeholder="Ex.: Cejusc" value={value.recipient} onChange={(event) => set({ recipient: event.target.value })} /></label>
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
        <p className="panel-note">Uma coluna nova aparece aqui depois de salvar a lista. A relação reúne os registros pela data-base com que entraram, e o sistema não a envia.</p>
      </>}
    </fieldset>
  );
}
