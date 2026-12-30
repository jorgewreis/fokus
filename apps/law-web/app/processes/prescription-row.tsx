'use client';

import type { LawProcessListItem } from '@fokus/contracts';
import { processPrescription, useUnitCompetences } from '../../lib/unit-competences';
import { DoubleTag } from './double-tag';
import { prescriptionTag, prescriptionTip } from './prescription-model';

/** Linha "Prescrição" da ficha: a pior situação entre as imputações. O detalhe fica na aba Imputações. */
export function PrescriptionRow({ item }: { item: LawProcessListItem }) {
  const use = processPrescription(useUnitCompetences(), item);
  // Sem a competência, só o processo que já tem imputação mostra a linha.
  if (item.prescription === undefined || (item.prescription === null && (use === 'none' || use === 'kept'))) return null;
  const tag = prescriptionTag(item.prescription);
  return (
    <div className="pd-row">
      <dt>Prescrição</dt>
      <dd>
        <span className="pd-value">
          {tag ? <DoubleTag tone={tag.tone} fact={tag.date} mark={tag.mark} /> : <span className="pd-empty">Nenhuma imputação acompanhada</span>}
          <span className="pd-help" style={{ display: 'block' }}>{item.prescription ? prescriptionTip(item.prescription) : 'Registre o crime e as datas na aba Imputações para acompanhar o prazo.'}</span>
        </span>
      </dd>
    </div>
  );
}
