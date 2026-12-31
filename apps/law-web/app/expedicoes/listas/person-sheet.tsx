'use client';

import { useState } from 'react';
import { invalidateLaw } from '../../../lib/law-query';
import { PersonDialog, type PersonDialogTarget } from '../../pessoas/person-dialog';
import { useLawSession } from '../../session-context';
import '../../processes/processes.css';
import '../../pessoas/people.css';
import '../../phone-list.css';

/** A ficha de Contatos, aberta por cima da lista, com as mesmas permissões de lá. */
export function PersonSheet({ personId, onClose }: { personId: string; onClose: () => void }) {
  const { authorization } = useLawSession();
  const permissions = authorization?.permissions ?? [];
  const [target, setTarget] = useState<PersonDialogTarget>({ mode: 'open', personId });
  // O nome e o nascimento aparecem no cartão: salva a ficha, a lista é relida.
  const saved = () => { void invalidateLaw('/control-lists'); onClose(); };
  return <PersonDialog target={target} canManage={permissions.includes('person.manage')} onCancel={onClose} onSaved={saved} onNavigate={setTarget} />;
}
