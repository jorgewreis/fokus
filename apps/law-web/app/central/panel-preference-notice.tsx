'use client';

import { Button } from '@fokus/ui';

type Props = {
  usingDefault: boolean;
  reading: boolean;
  saveFailed: boolean;
  retryRead: () => void;
  retrySave: () => void;
};

export function PanelPreferenceNotice({ usingDefault, reading, saveFailed, retryRead, retrySave }: Props) {
  if (usingDefault) {
    return (
      <div className="central-preference-notice">
        <p className="central-problem" role="alert">Não foi possível ler a disposição salva do painel. Exibindo a disposição padrão temporariamente.</p>
        <Button action="retry" isDisabled={reading} onClick={retryRead}>{reading ? 'Buscando disposição salva…' : 'Tentar ler novamente'}</Button>
      </div>
    );
  }
  if (saveFailed) {
    return (
      <div className="central-preference-notice">
        <p className="central-problem" role="alert">Não foi possível salvar a disposição do painel. As alterações continuam abertas nesta tela.</p>
        <Button action="retry" onClick={retrySave}>Tentar salvar novamente</Button>
      </div>
    );
  }
  return null;
}
