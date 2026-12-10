import { test, expect } from '@playwright/test';

test('the team row opens its titled detail and team and club branding are edited in their own scope', async ({ page }) => {
  const club = {
    id: 'club', name: 'Dornbirn Lions', slug: 'lions', sportCode: 'basketball',
    actions: ['club.update'], teamActions: ['team.create'],
    logoUrl: '/club-logo.png', primaryColor: '#123456', secondaryColor: '#654321',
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
    competitionEntries: {
      canEdit: true,
      seasons: [
        { id: 'current', label: '2026/27', startsOn: '2026-07-01', endsOn: '2027-07-01', timezone: 'Europe/Vienna' },
        { id: 'past', label: '2025/26', startsOn: '2025-07-01', endsOn: '2026-07-01', timezone: 'Europe/Vienna' },
      ],
      options: [
        { competitionSeasonId: 'league', seasonId: 'current', federationId: 'oebb', name: 'Liga', selected: true },
        { competitionSeasonId: 'cup', seasonId: 'current', federationId: 'oebb', name: 'Cup', selected: false },
        { competitionSeasonId: 'tournament', seasonId: 'current', federationId: null, name: 'Turnier', selected: false },
        { competitionSeasonId: 'other', seasonId: 'current', federationId: 'other', name: 'Anderer Verband', selected: false },
        { competitionSeasonId: 'old-cup', seasonId: 'past', federationId: 'oebb', name: 'Alter Cup', selected: true },
      ],
    },
  };

  await page.clock.setFixedTime(new Date('2026-12-10T12:00:00Z'));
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
    if (path === '/api/v1/admin/clubs/club') {
      if (request.method() === 'PUT') Object.assign(club, request.postDataJSON());
      return respond(club);
    }
    if (path === '/api/v1/admin/clubs/club/teams') return respond({ items: [team] });
    if (path === '/api/v1/sport-types') return respond({ items: [{ id: 'basketball', code: 'basketball' }] });
    if (path === '/api/v1/age-groups') return respond({ items: [group] });
    if (path === '/api/v1/admin/teams/team') {
      if (request.method() === 'GET') return respond(draft);
      const change = request.postDataJSON();
      if (change.teamName === club.name) {
        return route.fulfill({ status: 409, json: { error: { code: 'TEAM_NAME_EXISTS' } } });
      }
      for (const entry of change.competitionEntryChanges ?? []) {
        draft.competitionEntries.options.find((option) => option.competitionSeasonId === entry.competitionSeasonId).selected =
          entry.selected;
      }
      team = { ...team, name: change.titleOverride, shortName: change.shortNameOverride };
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
  const teamName = editor.getByRole('textbox', { name: 'Teamname', exact: true });
  await expect(teamName).toHaveValue('Dornbirn Lions MU16');
  await expect(editor.locator('ion-input')).toHaveCount(2);
  await expect(editor.getByText('Vorschau des Anzeigenamens')).toHaveCount(0);
  await expect(editor.getByRole('img', { name: 'Logo' })).toHaveAttribute('src', club.logoUrl);
  await expect(editor.locator('input[type="color"]').first()).toHaveValue(club.primaryColor);
  await teamName.fill(club.name);
  await editor.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(editor.getByRole('alert')).toContainText('In dieser Altersklasse gibt es bereits ein Team mit diesem Namen.');
  await expect(teamName).toHaveValue(club.name);
  await teamName.fill('Dornbirn Lions MU16 Roar');
  await expect(editor.getByRole('alert')).toHaveCount(0);
  const league = editor.getByRole('button', { name: 'Liga', exact: true });
  const cup = editor.getByRole('button', { name: 'Cup', exact: true });
  const tournament = editor.getByRole('button', { name: 'Turnier', exact: true });
  await expect(league).toHaveAttribute('aria-pressed', 'true');
  await expect(editor.getByRole('button', { name: 'Anderer Verband' })).toHaveCount(0);
  await expect(editor.getByRole('button', { name: 'Alter Cup' })).toHaveCount(0);
  await league.click();
  await cup.focus();
  await cup.press('Space');
  await tournament.click();
  await expect(cup).toHaveAttribute('aria-pressed', 'true');
  await expect(tournament).toHaveAttribute('aria-pressed', 'true');
  await editor.getByRole('textbox', { name: 'Kurzname', exact: true }).fill('Lions Roar');
  await editor.locator('input[type="color"]').first().fill('#224466');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    canvas.getContext('2d').fillRect(0, 0, 1, 1);
    return canvas.toDataURL().split(',')[1];
  });
  await editor.locator('input[type="file"]').setInputFiles({
    name: 'roar.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
  });
  await expect(editor.getByRole('img', { name: 'Logo' })).toHaveAttribute('src', /^data:image\/(png|webp);base64,/);
  const saved = page.waitForRequest((request) =>
    new URL(request.url()).pathname === '/api/v1/admin/teams/team' && request.method() === 'PUT');
  await editor.getByRole('button', { name: 'Speichern', exact: true }).click();
  expect((await saved).postDataJSON()).toMatchObject({
    teamName: 'Dornbirn Lions MU16 Roar', titleOverride: 'Dornbirn Lions MU16 Roar',
    shortNameOverride: 'Lions Roar', titlePrefix: null, titleSuffix: null,
    competitionEntryChanges: [
      { competitionSeasonId: 'league', selected: false },
      { competitionSeasonId: 'cup', selected: true },
      { competitionSeasonId: 'tournament', selected: true },
    ],
    branding: {
      logoMode: 'override', logoUrl: expect.stringMatching(/^data:image\/(png|webp);base64,/),
      primaryColorMode: 'override', primaryColor: '#224466',
      secondaryColorMode: 'inherit', secondaryColor: null,
    },
  });
  await expect(editor).not.toBeVisible();
  await expect(page.getByRole('heading', { name: 'Dornbirn Lions MU16 Roar', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Team bearbeiten', exact: true }).click();
  await expect(league).toHaveAttribute('aria-pressed', 'false');
  await expect(cup).toHaveAttribute('aria-pressed', 'true');
  await expect(tournament).toHaveAttribute('aria-pressed', 'true');
  await editor.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(editor).not.toBeVisible();
  await page.getByRole('button', { name: 'Teams', exact: true }).click();
  await page.getByRole('button', { name: 'Team', exact: true }).click();
  await expect(editor.getByRole('textbox', { name: 'Teamname', exact: true })).toHaveValue(club.name);
  await editor.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(editor).not.toBeVisible();

  await page.getByText('Einstellungen', { exact: true }).click();
  await page.getByText('Verein', { exact: true }).click();
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  const clubEditor = page.locator('ion-modal.club-editor');
  await expect(clubEditor.getByRole('img', { name: 'Logo' })).toHaveAttribute('src', '/club-logo.png');
  const clubColors = clubEditor.locator('input[type="color"]');
  await expect(clubColors.first()).toHaveValue('#123456');
  await expect(clubColors.last()).toHaveValue('#654321');
  await clubColors.first().fill('#336699');
  await clubColors.last().fill('#663399');
  await clubEditor.locator('input[type="file"]').setInputFiles({
    name: 'club.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
  });
  await expect(clubEditor.getByRole('img', { name: 'Logo' })).toHaveAttribute('src', /^data:image\/(png|webp);base64,/);
  const clubSaved = page.waitForRequest((request) =>
    new URL(request.url()).pathname === '/api/v1/admin/clubs/club' && request.method() === 'PUT');
  await clubEditor.getByRole('button', { name: 'Speichern', exact: true }).click();
  expect((await clubSaved).postDataJSON()).toMatchObject({
    logoUrl: expect.stringMatching(/^data:image\/(png|webp);base64,/),
    primaryColor: '#336699', secondaryColor: '#663399',
  });
  await expect(clubEditor).not.toBeVisible();
});
