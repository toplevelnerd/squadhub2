import { test, expect } from '@playwright/test';

const federationId = 'df8d6024-be9b-4905-913e-1dccaea2ba71';
test.beforeEach(async ({ page }) => {
  let groups = [
    { id: 'existing', code: 'MU14', label: 'MU14', minAge: null, maxAge: 13, genderCategory: 'male', federationId, isActive: true },
    { id: 'inactive', code: 'OLD', label: 'Alte Klasse', minAge: null, maxAge: null, genderCategory: 'open', federationId, isActive: false },
  ];
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const body = request.method() === 'GET' || request.method() === 'DELETE' ? {} : request.postDataJSON();
    const respond = (json, status = 200) => route.fulfill({ status, json });
    if (url.pathname === '/api/v1/seasons') return respond({ items: [] });
    if (url.pathname === '/api/v1/admin/federations') return respond({ items: [{ id: federationId, code: 'OEBB', name: 'Basketball Österreich', day: 31, month: 12, yearBasis: 'season_start' }] });
    if (url.pathname === '/api/v1/age-groups') return respond({ items: groups });
    if (url.pathname.endsWith('/usage')) {
      const linked = url.pathname.includes('/existing/');
      return respond({ teams: linked ? 2 : 0, opponentTeams: 0, federationRules: 0, total: linked ? 2 : 0 });
    }
    if (request.method() === 'POST') {
      if (groups.some((g) => g.code === body.code)) return respond({ error: { code: 'AGE_GROUP_CODE_EXISTS' } }, 409);
      const group = { ...body, id: 'created', isActive: true };
      groups.push(group);
      return respond(group, 201);
    }
    const id = url.pathname.split('/').pop();
    if (request.method() === 'PUT') {
      groups = groups.map((g) => g.id === id ? { ...g, ...body } : g);
      return respond(groups.find((g) => g.id === id));
    }
    if (request.method() === 'DELETE') {
      if (id === 'existing') return respond({ error: { code: 'AGE_GROUP_IN_USE' } }, 409);
      groups = groups.filter((g) => g.id !== id);
      return route.fulfill({ status: 204 });
    }
    return respond({ error: { code: 'NOT_FOUND' } }, 404);
  });
  await page.goto('/tests/age-groups.html');
  await page.getByText('Basketball Österreich', { exact: true }).click();
  await expect(page.locator('ion-modal.federation-editor')).toBeVisible();
});
const editor = (page) => page.locator('ion-modal.age-group-editor');
const field = (page, index) => editor(page).locator('ion-input').nth(index).locator('input');
const save = (page) => editor(page).getByRole('button', { name: 'Speichern', exact: true });

test('409 remains editable; retry and Back close only the child and never trap the parent', async ({ page }) => {
  await page.getByRole('button', { name: 'Altersklasse anlegen', exact: true }).click();
  await field(page, 0).fill('MU14');
  await field(page, 1).fill('Neue Klasse');
  await save(page).click();
  await expect(editor(page).getByRole('alert')).toContainText('Dieses Kürzel existiert bereits in diesem Verband');
  await expect(editor(page).getByRole('button', { name: 'Schließen', exact: true })).toBeEnabled();
  await expect(save(page)).toBeEnabled();
  await field(page, 0).fill('MU15');
  await save(page).click();
  await expect(editor(page)).not.toBeVisible();
  const parent = page.locator('ion-modal.federation-editor');
  await expect(parent).toBeVisible();
  await parent.getByText('Neue Klasse', { exact: true }).click();
  await editor(page).getByRole('button', { name: 'Schließen', exact: true }).click();
  await expect(editor(page)).not.toBeVisible();
  await parent.getByRole('button', { name: 'Verbände', exact: true }).click();
  await expect(parent).not.toBeVisible();
  await page.getByRole('button', { name: 'Verband anlegen', exact: true }).click();
  await expect(parent).toBeVisible();
});

test('linked groups deactivate into the labelled lower section; permanent deletion stays blocked', async ({ page }) => {
  const parent = page.locator('ion-modal.federation-editor');
  await parent.getByText('MU14', { exact: true }).first().click();
  await expect(editor(page).getByText('Danger Zone')).toBeVisible();
  await editor(page).getByRole('button', { name: 'Endgültig löschen', exact: true }).click();
  await expect(editor(page).getByRole('alert')).toContainText('Verknüpfte Datensätze');
  await editor(page).getByRole('button', { name: 'Altersklasse deaktivieren', exact: true }).click();
  const alert = page.locator('ion-alert');
  await expect(alert).toContainText('2 Teams');
  await alert.getByRole('button', { name: 'Altersklasse deaktivieren', exact: true }).click();
  await expect(editor(page)).not.toBeVisible();
  const inactive = parent.locator('.inactive-age-groups');
  await expect(inactive.getByText('MU14', { exact: true }).first()).toBeVisible();
  await expect(inactive.getByText('Inaktiv', { exact: true })).toHaveCount(2);
  await inactive.getByText('MU14', { exact: true }).first().click();
  await editor(page).getByRole('button', { name: 'Altersklasse reaktivieren', exact: true }).click();
  await alert.getByRole('button', { name: 'Altersklasse reaktivieren', exact: true }).click();
  await expect(editor(page)).not.toBeVisible();
  await expect(parent.locator('.inactive-age-groups').getByText('MU14', { exact: true })).toHaveCount(0);
});

test('an unused mistaken class can be permanently deleted only after confirmation', async ({ page }) => {
  const parent = page.locator('ion-modal.federation-editor');
  await parent.getByText('Alte Klasse', { exact: true }).click();
  await editor(page).getByRole('button', { name: 'Endgültig löschen', exact: true }).click();
  const alert = page.locator('ion-alert');
  await expect(alert).toContainText('kann nicht rückgängig gemacht werden');
  await alert.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(editor(page)).toBeVisible();
  await editor(page).getByRole('button', { name: 'Endgültig löschen', exact: true }).click();
  await alert.getByRole('button', { name: 'Endgültig löschen', exact: true }).click();
  await expect(editor(page)).not.toBeVisible();
  await expect(parent.getByText('Alte Klasse', { exact: true })).toHaveCount(0);
});
