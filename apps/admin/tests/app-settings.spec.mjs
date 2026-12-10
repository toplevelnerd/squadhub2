import { test, expect } from '@playwright/test';

test.use({ locale: 'de-DE' });

test('remembers the last club and offers the language in App settings', async ({ page, context }) => {
  const clubs = [
    { id: 'lions', name: 'Dornbirn Lions', sportCode: 'basketball' },
    { id: 'pirates', name: 'Piraten', sportCode: 'basketball' },
    { id: 'bears', name: 'Bären', sportCode: 'basketball' },
  ];
  let accessibleClubs = clubs;
  await context.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/auth/providers') return route.fulfill({ json: { google: true } });
    if (path === '/api/v1/me') return route.fulfill({ json: {
      userId: 'manager', systemAdmin: false,
      clubRoles: accessibleClubs.map(({ id, name }) => ({ clubId: id, clubName: name, role: 'manager' })),
    } });
    const club = clubs.find(({ id }) => path === '/api/v1/admin/clubs/' + id);
    return route.fulfill({ json: club ? { ...club, actions: [], teamActions: [] } : { items: [] } });
  });

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Verein auswählen', exact: true })).toBeVisible();
  await page.getByText('Dornbirn Lions', { exact: true }).click();
  await expect(page.locator('.menu-club')).toHaveText('Dornbirn Lions');
  await expect(page.locator('.menu-links ion-label')).toHaveText([
    'Übersicht', 'Eigene Teams', 'Spieler', 'Trainer', 'Wettbewerbe', 'Vereine / Teams',
    'Spieler-Team-Historie', 'Saisonen', 'Spiele', 'Einstellungen',
  ]);
  await expect(page.locator('.workspace-header ion-select')).toHaveCount(0);
  await page.getByText('Einstellungen', { exact: true }).click();
  await page.getByText('App', { exact: true }).click();
  await expect(page.getByRole('heading', { name: 'App', exact: true })).toBeVisible();
  await page.locator('.settings-list ion-select').click();
  await page.locator('ion-popover ion-radio').filter({ hasText: 'Englisch' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');

  const reopened = await context.newPage();
  await reopened.goto('/');
  await expect(reopened.locator('.menu-club')).toHaveText('Dornbirn Lions');
  await expect(reopened.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  await expect(reopened.locator('html')).toHaveAttribute('lang', 'en');

  accessibleClubs = clubs.slice(1);
  await reopened.reload();
  await expect(reopened.getByRole('heading', { name: 'Choose club', exact: true })).toBeVisible();
  await expect(reopened.getByText('Dornbirn Lions', { exact: true })).toHaveCount(0);
});
