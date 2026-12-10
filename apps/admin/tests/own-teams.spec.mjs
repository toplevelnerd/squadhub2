import { test, expect } from '@playwright/test';

test('the team row opens its titled detail and the fullscreen editor can save a suffix alone', async ({ page }) => {
  const club = {
    id: 'club', name: 'Dornbirn Lions', slug: 'lions', sportCode: 'basketball',
    actions: [], teamActions: ['team.create'],
  };
  let team = {
    id: 'team', clubId: club.id, name: 'Dornbirn Lions MU16', shortName: 'Lions MU16',
    ageGroupId: 'mu16', ageGroupLabel: 'MU16', federationName: 'Basketball Österreich',
    teamName: '', actions: ['team.update'],
  };
  const group = { id: team.ageGroupId, label: 'MU16', code: 'MU16', federationId: 'oebb',
    federationName: team.federationName, isActive: true };
  const draft = {
    ageGroupId: group.id, teamName: '', titlePrefix: null, titleSuffix: null,
    titleOverride: null, shortNameOverride: null,
    branding: { logoMode: 'inherit', primaryColorMode: 'inherit', secondaryColorMode: 'inherit' },
  };

  await page.addInitScript(() => localStorage.setItem('squadhub2.locale', 'de'));
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const respond = (json) => route.fulfill({ json });
    if (path === '/api/v1/auth/providers') return respond({ google: true });
    if (path === '/api/v1/me') return respond({
      userId: 'manager', systemAdmin: false,
      clubRoles: [{ clubId: club.id, clubName: club.name, role: 'manager' }],
    });
    if (path === '/api/v1/admin/clubs/club') return respond(club);
    if (path === '/api/v1/admin/clubs/club/teams') return respond({ items: [team] });
    if (path === '/api/v1/sport-types') return respond({ items: [{ id: 'basketball', code: 'basketball' }] });
    if (path === '/api/v1/age-groups') return respond({ items: [group] });
    if (path === '/api/v1/admin/teams/team') {
      if (request.method() === 'GET') return respond(draft);
      const change = request.postDataJSON();
      team = { ...team, name: [club.name, group.label, change.teamName, change.titleSuffix].filter(Boolean).join(' ') };
      return respond(team);
    }
    return respond({ items: [] });
  });
  await page.goto('/');
  await page.getByText('Eigene Teams', { exact: true }).click();
  const row = page.locator('ion-item').filter({ hasText: 'Dornbirn Lions MU16' });
  await expect(row.locator('ion-button')).toHaveCount(0);
  await row.locator('.club-mark').click();
  await expect(page.getByRole('heading', { name: team.name, level: 1 })).toBeVisible();
  await expect(page.locator('ion-segment-button').filter({ hasText: 'Kader' })).toBeVisible();
  await page.getByRole('button', { name: 'Team bearbeiten', exact: true }).click();

  const editor = page.locator('ion-modal.team-editor');
  await expect(editor).toBeVisible();
  await editor.getByRole('textbox', { name: 'Suffix', exact: true }).fill('Roar');
  await expect(editor.getByText('Dornbirn Lions MU16 Roar', { exact: true })).toBeVisible();
  const saved = page.waitForRequest((request) =>
    new URL(request.url()).pathname === '/api/v1/admin/teams/team' && request.method() === 'PUT');
  await editor.getByRole('button', { name: 'Speichern', exact: true }).click();
  expect((await saved).postDataJSON()).toMatchObject({ teamName: '', titleOverride: null, titleSuffix: 'Roar' });
  await expect(editor).not.toBeVisible();
  await expect(page.getByRole('heading', { name: 'Dornbirn Lions MU16 Roar', level: 1 })).toBeVisible();
});
