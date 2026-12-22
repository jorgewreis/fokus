import { expect, test } from '@playwright/test';
import { authorization, mockApi, signedIn, type Replies } from './support';

// O menu lateral só existe em tela larga: o mesmo computador em qualquer combinação do test:e2e:cross (REI-883).
test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });

// REI-726: módulo fora do plano da unidade aparece esmaecido no trilho, com aviso, e não abre.
const everything = [...authorization.permissions, 'process.read', 'person.read', 'work.read'];

function replies(availability: object | null): Replies {
  return {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: { ...authorization, role: 'lead', permissions: everything } },
    'GET /unit/summary': { status: 200, body: { synced: true, syncedAt: '2026-12-11T12:00:00.000Z', portalUrl: null, availability } },
  };
}

const availability = {
  planName: 'Gestão de Expedientes', status: 'active',
  modules: [{ code: 'expedicoes', status: 'active' }, { code: 'processos', status: 'active' }],
  offers: { contatos: ['Cartório Criminal', 'Cartório Cível'] },
};

test('fades the module that is outside the plan, explains it on hover and on focus, and does not open it', async ({ page }) => {
  await mockApi(page, replies(availability));
  await page.goto('/expedicoes');

  const locked = page.getByRole('button', { name: 'Pessoas' });
  await expect(locked).toHaveAttribute('aria-disabled', 'true');
  await expect(locked).toHaveAttribute('aria-description', /Está disponível no plano Cartório Criminal ou Cartório Cível ou por contratação pelo painel administrativo\./);
  await expect(page.getByRole('button', { name: 'Processos' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Gestão de Contatos' })).toHaveCount(0);

  await locked.hover();
  await expect(page.getByRole('tooltip')).toContainText('não faz parte do plano Gestão de Expedientes');
  await page.mouse.move(0, 0);
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await locked.focus();
  await expect(page.getByRole('tooltip')).toContainText('por contratação pelo painel administrativo');
  await locked.click({ force: true });
  await expect(page).toHaveURL(/\/expedicoes$/);
});

test('keeps every module open without data from the Cloud', async ({ page }) => {
  await mockApi(page, replies(null));
  await page.goto('/expedicoes');

  await expect(page.getByRole('button', { name: 'Pessoas' })).toBeEnabled();
  await expect(page.locator('.law-navigation__module[aria-disabled=true]')).toHaveCount(0);
});
