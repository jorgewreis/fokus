import { Dialog, Icon } from '@fokus/ui';
import type { LawProcess, LawProcessListItem } from '@fokus/contracts';
import Link from 'next/link';
import { ViewTransition } from 'react';
import { ProcessDetailBody } from './process-detail';
import { PROCESS_SWAP } from './process-swap';
import { USUAL_SITUATION } from './labels';
import { tipProps } from '../hint-layer';

const processSwap = { [PROCESS_SWAP]: 'law-swap', default: 'none' };

/** Card do processo aberto sobre o Acervo: janela não modal, para a lista atrás seguir clicável. */
export function ProcessCard({ item, onClose, ...body }: {
  item: LawProcessListItem; onClose: () => void; canCreate: boolean; canManageInclusions: boolean; canRegisterPeople: boolean;
  onMetadataSaved: (process: LawProcess) => void; onSituationSaved: (situation: LawProcessListItem['situation']) => void;
}) {
  return (
    <ViewTransition enter="law-slide-in" exit="law-slide-out" update={processSwap} default="none">
      <Dialog placement="none" modal={false} key={item.cnj} id="process-detail" className="processes-detail process-scope"
        aria-label="Detalhe do processo" aria-describedby="process-detail-number" onDismiss={onClose}>
        <header className="pd-head">
          <div className="pd-title">
            <h2 id="process-detail-number">{item.cnj}</h2>
            <p>{item.className ?? 'Classe não informada'}</p>
            {item.subjects.length > 0 && <p>{item.subjects.join(' · ')}</p>}
          </div>
          <div className="pd-tools">
            <Link className="pd-tool" href={`/processos/${encodeURIComponent(item.cnj)}`} aria-label="Abrir página do processo" {...tipProps('Abrir página do processo')}><Icon name="external-link" /></Link>
            <button type="button" className="pd-tool" aria-label="Fechar" onClick={onClose}><Icon name="x" /></button>
          </div>
          {/* A situação comum já está na aba Dados: aqui, só a que foge dela. */}
          {item.situation && item.situation.text !== USUAL_SITUATION && <span className="pd-chip pd-chip--status">{item.situation.text}</span>}
        </header>
        <ProcessDetailBody item={item} {...body} />
      </Dialog>
    </ViewTransition>
  );
}
