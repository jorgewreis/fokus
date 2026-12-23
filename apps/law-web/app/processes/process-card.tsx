import { Dialog } from '@fokus/ui';
import type { LawProcess, LawProcessListItem } from '@fokus/contracts';
import Link from 'next/link';
import { ViewTransition } from 'react';
import { ProcessDetailBody } from './process-detail';
import { PROCESS_SWAP } from './process-swap';
import './process-card.css';

const processSwap = { [PROCESS_SWAP]: 'law-swap', default: 'none' };

/** Card do processo aberto sobre o Acervo: janela não modal, para a lista atrás seguir clicável. */
export function ProcessCard({ item, onClose, ...body }: {
  item: LawProcessListItem; onClose: () => void; canCreate: boolean; canManageInclusions: boolean; canRegisterPeople: boolean;
  onMetadataSaved: (process: LawProcess) => void; onSituationSaved: (situation: LawProcessListItem['situation']) => void;
}) {
  return (
    <ViewTransition enter="law-slide-in" exit="law-slide-out" update={processSwap} default="none">
      <Dialog placement="none" modal={false} key={item.cnj} id="process-detail" className="processes-detail"
        aria-label="Detalhe do processo" aria-describedby="process-detail-number" onDismiss={onClose}>
        <header className="pd-head">
          <div className="pd-title">
            <h2 id="process-detail-number">{item.cnj}</h2>
            <p>{[item.className ?? 'Classe não informada', ...item.subjects].join(' · ')}</p>
          </div>
          {item.situation && <span className="pd-chip pd-chip--status">{item.situation.text}</span>}
          <Link className="pd-chip" href={`/processos/${encodeURIComponent(item.cnj)}`}>Abrir página do processo</Link>
        </header>
        <ProcessDetailBody item={item} {...body} />
        <footer className="pd-foot">
          <button type="button" className="fs-btn act-cancel" onClick={onClose}>Fechar</button>
        </footer>
      </Dialog>
    </ViewTransition>
  );
}
