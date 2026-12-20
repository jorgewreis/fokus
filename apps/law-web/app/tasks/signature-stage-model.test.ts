import { describe, expect, it } from 'vitest';
import {
  REQUEST_SIGNATURE_SUBMIT_LABEL,
  SIGNATURE_DISCLAIMER,
  resolveSignatureOutcome,
  signatureDetailModel,
  signatureOutcomeLabels,
  signatureStageModel,
  type SignatureListSource,
} from './signature-stage-model';

const base: SignatureListSource = {
  id: 'sig-1',
  spaceId: 'space-synthetic',
  workItemId: 'draft',
  title: 'Minutar ofício',
  expeditionTitle: 'Ofício sintético',
  cnj: '0000001-00.2026.8.05.0001',
  confidentialityLevel: 0,
  systemName: 'Sistema externo sintético',
  requestedBy: 'Servidora Sintética',
  requestedAt: '2026-12-02T12:00:00.000Z',
  dueAt: null,
};

describe('resolveSignatureOutcome', () => {
  it('keeps waiting when the profile may complete', () => {
    expect(resolveSignatureOutcome(base, { canComplete: true })).toBe('waiting');
  });

  it('marks blocked without update permission or when not the signer', () => {
    expect(resolveSignatureOutcome(base, { canComplete: false })).toBe('blocked');
    expect(resolveSignatureOutcome({ ...base, isDesignatedSigner: false }, { canComplete: true }))
      .toBe('blocked');
  });

  it('marks registered when a closure exists or the demo forces it', () => {
    expect(resolveSignatureOutcome({ ...base, closedAt: '2026-12-03T15:00:00.000Z' }, { canComplete: true }))
      .toBe('registered');
    expect(resolveSignatureOutcome({ ...base, outcome: 'registered' }, { canComplete: false }))
      .toBe('registered');
  });
});

describe('signatureStageModel', () => {
  it('exposes waiting status, next step and synthetic history without claiming the system signs', () => {
    const model = signatureStageModel(base, { canComplete: true });
    expect(model.outcome).toBe('waiting');
    expect(model.statusLabel).toBe(signatureOutcomeLabels.waiting);
    expect(model.canRegisterCompletion).toBe(true);
    expect(model.nextStep).toContain('Assine em «Sistema externo sintético»');
    expect(model.nextStep).toContain('não assina nem envia');
    expect(model.disclaimer).toBe(SIGNATURE_DISCLAIMER);
    expect(model.history).toHaveLength(1);
    expect(model.history[0]?.label).toContain('Pedido registrado por Servidora Sintética');
  });

  it('explains blocked profiles with a readable next step', () => {
    const model = signatureStageModel(base, { canComplete: false });
    expect(model.outcome).toBe('blocked');
    expect(model.statusLabel).toBe('Bloqueada');
    expect(model.canRegisterCompletion).toBe(false);
    expect(model.blockReason).toContain('permissão');
    expect(model.nextStep).toContain('magistrada com permissão');
    expect(model.nextStep).not.toBe(model.blockReason);
  });

  it('shows registered history after a synthetic closure', () => {
    const model = signatureStageModel({
      ...base,
      closedAt: '2026-12-03T18:00:00.000Z',
      closedBy: 'Magistrada Sintética',
    }, { canComplete: true });
    expect(model.outcome).toBe('registered');
    expect(model.statusLabel).toBe('Registrada');
    expect(model.canRegisterCompletion).toBe(false);
    expect(model.history).toHaveLength(2);
    expect(model.history[1]?.label).toContain('Baixa registrada por Magistrada Sintética');
    expect(model.nextStep).toContain('Baixa já registrada');
  });
});

describe('signatureDetailModel', () => {
  it('returns null outside the signature stage', () => {
    expect(signatureDetailModel({
      stageCode: 'in_progress',
      stageCategory: 'active',
      canComplete: true,
    })).toBeNull();
  });

  it('builds waiting and registered detail models', () => {
    const waiting = signatureDetailModel({
      stageCode: 'awaiting_signature',
      stageCategory: 'active',
      canComplete: true,
      requestedBy: 'Servidora Sintética',
      requestedAt: '2026-12-02T12:00:00.000Z',
      systemName: 'PJe sintético',
    });
    expect(waiting?.outcome).toBe('waiting');
    expect(waiting?.nextStep).toContain('PJe sintético');

    const registered = signatureDetailModel({
      stageCode: 'completed',
      stageCategory: 'completed',
      canComplete: false,
      closedAt: '2026-12-03T18:00:00.000Z',
      closedBy: 'Magistrada Sintética',
      requestedAt: '2026-12-02T12:00:00.000Z',
    });
    expect(registered?.outcome).toBe('registered');
  });
});

describe('request copy', () => {
  it('uses a label that does not imply sending the document', () => {
    expect(REQUEST_SIGNATURE_SUBMIT_LABEL).toBe('Registrar pedido de assinatura');
    expect(REQUEST_SIGNATURE_SUBMIT_LABEL.toLowerCase()).not.toContain('enviar');
  });
});
