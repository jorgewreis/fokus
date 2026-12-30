'use client';

import type { LawCompetenceImpact, LawUnitCompetence, LawUnitCompetencesView } from '@fokus/contracts';
import { Button, Dialog, LoadingState } from '@fokus/ui';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence } from 'motion/react';
import { useState } from 'react';
import { LawApiError, lawGet, lawSend } from '../../../lib/law-api';
import { getLawQueryClient, invalidateLaw, lawQuery, lawQueryKey } from '../../../lib/law-query';
import { COMPETENCES_PATH } from '../../../lib/unit-competences';
import { competenceState, impactLines } from './competences-model';

type Review = { item: LawUnitCompetence; impact: LawCompetenceImpact };

/** Competências da unidade (29/12/2026): a gestão importa e remove complementos. Antes de confirmar, a tela mostra o que muda e o que fica. */
export function CompetencesCard() {
  const query = useQuery(lawQuery<LawUnitCompetencesView>(COMPETENCES_PATH));
  const [review, setReview] = useState<Review | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const view = query.data;

  async function open(item: LawUnitCompetence) {
    if (busy) return;
    setBusy(true); setNotice(''); setError('');
    try {
      const action = item.status === 'active' ? 'remove' : 'import';
      setReview({ item, impact: await lawGet<LawCompetenceImpact>(`${COMPETENCES_PATH}/${item.code}/impact?action=${action}`) });
    } catch { setError('Não foi possível conferir o que muda. Tente novamente.'); } finally { setBusy(false); }
  }

  async function confirm() {
    if (!review || busy) return;
    setBusy(true); setError('');
    try {
      const saved = await (await lawSend('POST', `${COMPETENCES_PATH}/${review.item.code}/${review.impact.action}`)).json() as LawUnitCompetencesView;
      getLawQueryClient().setQueryData(lawQueryKey(COMPETENCES_PATH), saved);
      setNotice(`${review.item.label}: competência ${review.impact.action === 'import' ? 'importada' : 'removida'}. A mudança foi registrada na auditoria.`);
      setReview(null);
      await invalidateLaw('/processes');
    } catch (failure) {
      setError(failure instanceof LawApiError && failure.code === 'competence_unavailable' ? 'Esta competência ainda está em preparação.'
        : failure instanceof LawApiError && failure.code === 'permission_denied' ? 'Somente a administração, a chefia ou a magistrada pode mudar as competências.' : 'Não foi possível salvar. Nada foi alterado.');
    } finally { setBusy(false); }
  }
  const close = () => { setReview(null); setError(''); };
  const removing = review?.impact.action === 'remove';

  return (
    <section className="perm-card un-card" aria-labelledby="un-competences-title">
      <h2 id="un-competences-title">Competências da unidade</h2>
      <p className="un-sub">Cada competência acrescenta o que é próprio dela aos módulos. {view && !view.canManage ? 'Somente a administração, a chefia ou a magistrada pode mudar.' : 'Importar ou remover não altera o que já foi expedido.'}</p>
      {notice && <p className="permissions-live-notice" role="status">{notice}</p>}
      {error && !review && <p className="panel-error" role="alert">{error}</p>}
      {query.isError && !view ? <p className="panel-error" role="alert">Não foi possível carregar as competências. Atualize a página.</p> : !view ? <LoadingState variant="lines" label="Carregando…" /> : (
        <>
        {!view.competences.some((item) => item.status === 'active') && <p className="un-sub">Nenhuma competência importada. A unidade usa só o que é comum a todas.</p>}
        <ul className="un-policies">
          {view.competences.map((item) => (
            <li key={item.code}>
              <div><strong>{item.label}</strong><p>{competenceState(item)}</p></div>
              {/* Sem desabilitar durante a leitura: o foco precisa voltar a este botão quando a janela fecha. */}
              {view.canManage && (item.status === 'active' || item.stage !== 'soon') && (
                <Button action={item.status === 'active' ? 'interrupt' : 'add'} aria-label={`${item.status === 'active' ? 'Remover' : 'Importar'} ${item.label}`} onClick={() => void open(item)}>
                  {item.status === 'active' ? 'Remover' : 'Importar'}
                </Button>
              )}
            </li>
          ))}
        </ul>
        </>
      )}
      <AnimatePresence>{review && (
        <Dialog placement="center" className="confirm-dialog law-panel" aria-labelledby="un-competence-review" onDismiss={close} canDismiss={() => !busy}>
          <h2 id="un-competence-review">{removing ? 'Remover' : 'Importar'} {review.item.label}?</h2>
          {impactLines(review.impact, !view?.competences.some((item) => item.status === 'active'), view?.prescription === 'offered').map((line) => <p key={line}>{line}</p>)}
          {error && <p className="panel-error" role="alert">{error}</p>}
          <div className="confirm-dialog__actions">
            <Button action="cancel" autoFocus isDisabled={busy} onClick={close}>Cancelar</Button>
            <Button action={removing ? 'interrupt' : 'confirm'} isDisabled={busy} onClick={() => void confirm()}>{busy ? 'Salvando…' : removing ? 'Remover competência' : 'Importar competência'}</Button>
          </div>
        </Dialog>
      )}</AnimatePresence>
    </section>
  );
}
