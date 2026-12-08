import { expect, test } from '@playwright/test';
import { authorization, list, mockApi, row, signedIn } from './support';

const pending = {
  id: 'sig-1', workItemId: 'draft', title: 'Minutar ofício', expeditionTitle: 'Ofício sintético', cnj: '0000001-00.2026.8.05.0001',
  confidentialityLevel: 0, systemName: 'Sistema externo sintético', requestedBy: 'Servidora Sintética',
  requestedAt: '2026-12-02T12:00:00.000Z', dueAt: null,
};
const settings = { signerSubject: 'judge-synthetic', systemName: 'Sistema externo sintético', signers: [{ subject: 'judge-synthetic', displayName: 'Magistrada Sintética' }] };
const task = row({ id: 'draft', title: 'Minutar ofício', nextStages: [{ code: 'awaiting_signature', name: 'Aguardando assinatura' }] });
const replies = {
  ...signedIn,
  'GET /workspaces/space/tasks': { status: 200, body: { ...list, items: [task] } },
  'GET /workspaces/space/signature-settings': { status: 200, body: settings },
  'GET /workspaces/space/work-items/draft/stage-history': { status: 200, body: [] },
};

test('announces what waits for a signature and records it in one click', async ({ page }) => {
  let signed = false;
  const calls = await mockApi(page, {
    ...replies,
    'GET /workspaces/space/signatures': () => ({ status: 200, body: signed ? [] : [pending] }),
    'POST /workspaces/space/signatures/sig-1/completion': () => { signed = true; return { status: 204 }; },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Assinaturas (1)' }).click();
  await expect(page.getByRole('rowheader', { name: /Sistema externo sintético/ })).toBeVisible();
  await page.getByRole('button', { name: 'Dar baixa em Minutar ofício' }).click();
  await expect(page.getByText('Baixa registrada em “Minutar ofício”.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Nenhuma assinatura pendente' })).toBeVisible();
  expect(calls.find((call) => call.key.endsWith('/completion'))?.csrf).toBe('csrf-synthetic');
});

test('saves the default signer and system of the stage', async ({ page }) => {
  const calls = await mockApi(page, {
    ...replies,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'work.catalog.manage'] } },
    'PUT /workspaces/space/signature-settings': { status: 204 },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Assinaturas' }).click();
  await page.getByText('Padrão da etapa de assinatura').click();
  await expect(page.getByLabel('Quem assina')).toHaveValue('judge-synthetic');
  await page.getByLabel('Sistema em que se assina').fill('Outro sistema');
  await page.getByRole('button', { name: 'Salvar padrão' }).click();
  await expect(page.getByText('Padrão salvo.')).toBeVisible();
  expect(calls.find((call) => call.key === 'PUT /workspaces/space/signature-settings')?.body)
    .toEqual({ signerSubject: 'judge-synthetic', systemName: 'Outro sistema' });
});

test('asks for a signature with the defaults already filled in', async ({ page }) => {
  const calls = await mockApi(page, { ...replies, 'PATCH /workspaces/space/work-items/draft/stage': { status: 204 } });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Ações de Minutar ofício' }).click();
  await page.getByRole('button', { name: 'Detalhes de Minutar ofício' }).click();
  const panel = page.getByRole('dialog');
  await panel.getByRole('button', { name: 'Pedir assinatura' }).click();
  await expect(panel.getByLabel('Quem assina')).toHaveValue('judge-synthetic');
  await panel.getByRole('button', { name: 'Enviar para assinatura' }).click();
  await expect(panel).toBeHidden();
  expect(calls.find((call) => call.key === 'PATCH /workspaces/space/work-items/draft/stage')?.body)
    .toEqual({ stage: 'awaiting_signature', signature: { signerSubject: 'judge-synthetic', systemName: 'Sistema externo sintético' } });
});
