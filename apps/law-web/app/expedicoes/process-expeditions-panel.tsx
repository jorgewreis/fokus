'use client';

/**
 * Painel de Expedições na ficha do processo (REI-857). Fica no módulo de Expedições; a ficha só importa este
 * arquivo para o registro rodar, sem o núcleo conhecer a lista.
 */
import { LinkedControlRecords } from './linked-control-records';
import { LinkedExpeditionsBlock } from './linked-expeditions-block';
import { registerProcessPanel } from '../processes/process-panel-registry';

registerProcessPanel({
  id: 'expedicoes',
  label: 'Expedições',
  order: 100,
  permission: 'work.read',
  preload: true,
  Component: ({ item, onCount }) => (
    <>
      <LinkedExpeditionsBlock key={`e-${item.cnj}`} cnj={item.cnj} onCount={onCount} />
      <LinkedControlRecords key={`c-${item.cnj}`} cnj={item.cnj} />
    </>
  ),
});
