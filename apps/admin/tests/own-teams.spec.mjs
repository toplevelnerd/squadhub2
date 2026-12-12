import { test, expect } from '@playwright/test';

const clubLogo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8v5SBgYGBiYGBgYGBAQAU2QGo4jF1qQAAAABJRU5ErkJggg==';

test('the team row opens its titled detail and team and club branding are edited in their own scope', async ({ page }) => {
  const club = {
    id: 'club', name: 'Dornbirn Lions', slug: 'lions', sportCode: 'basketball',
    actions: ['club.update'], teamActions: ['team.create'],
    logoUrl: '/club-logo.png', primaryColor: '#123456', secondaryColor: '#654321',
  };
  let teamPhoto = clubLogo;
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
  const game = {
    id: 'game', seasonId: 'season', seasonLabel: '2026/27', competitionSeasonId: 'edition',
    competitionName: 'Jugendliga', startsAt: '2026-12-10T18:00:00Z', status: 'completed', resultFormat: { mode: 'sum', unit: 'quarter', regularCount: 4 },
    homeTeam: { id: 'team', clubId: 'club', name: 'Dornbirn Lions', logoUrl: clubLogo },
    awayTeam: { id: 'visitor', clubId: null, name: 'Feldkirch' },
    homeScore: 80, awayScore: 72, periods: [1, 2, 3, 4].map(number => ({
      number, kind: 'regular', homeScore: 20, awayScore: 18,
    })),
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
    if (path === '/api/v1/admin/clubs/club') {
      if (request.method() === 'PUT') Object.assign(club, request.postDataJSON());
      return respond(club);
    }
    if (path === '/api/v1/admin/clubs/club/teams/team/photo') return respond({ photo: teamPhoto });
    if (path === '/api/v1/admin/clubs/club/teams') return respond({ items: [team] });
    if (path === '/api/v1/admin/teams/team/statistics-options') return respond({ items: [{
      id: 'season', label: '2026/27', startsOn: '2020-01-01', endsOn: '2100-01-01', timezone: 'Europe/Zurich',
      editions: [{ id: 'edition', name: 'Jugendliga', kind: 'league', phases: [] }],
    }] });
    if (path === '/api/v1/admin/teams/team/results/summary') {
      const played = { played: 1, forPerGame: 66, againstPerGame: 52 };
      const empty = { played: 0, forPerGame: null, againstPerGame: null };
      return respond({
        scoring: { overall: played, win: played, loss: empty, draw: empty },
        streaks: { current: null, longest: { win: 1, loss: 0, draw: 0 } },
        recent: [],
      });
    }
    if (path === '/api/v1/sport-types') return respond({ items: [{ id: 'basketball', code: 'basketball' }] });
    if (path === '/api/v1/admin/federations') return respond({ items: [] });
    if (path === '/api/v1/age-groups') return respond({ items: [group] });
    if (path === '/api/v1/admin/games') return respond({ items: [game] });
    if (path === '/api/v1/admin/games/game') return respond(game);
    if (path === '/api/v1/admin/competition-seasons/edition/entries') return respond({ items: [], opponentEntries: [] });
    if (path === '/api/v1/competitions') return respond({ items: [
      { id: 'league', name: 'Jugendliga', kind: 'league', sportCode: 'basketball' },
    ] });
    if (path === '/api/v1/admin/clubs/club/opponents') return respond({ items: [
      { id: 'opponent', name: 'Feldkirch', active: true,
        logoUrl: clubLogo, teams: [
        { id: 'visitor', name: 'Feldkirch MU16', active: true },
      ] },
    ] });
    if (path === '/api/v1/admin/teams/team') {
      if (request.method() === 'GET') return respond(draft);
      const change = request.postDataJSON();
      if (change.teamName === club.name) {
        return route.fulfill({ status: 409, json: { error: { code: 'TEAM_NAME_EXISTS' } } });
      }
      if ('photo' in change) teamPhoto = change.photo;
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
  const workspaceHeader = page.locator('#workspace-header');
  const banner = page.locator('.team-banner');
  await expect(banner).toBeVisible();
  await expect(page.locator('.team-profile-name')).toHaveText(team.name);
  const navbarTitle = workspaceHeader.getByRole('heading', { name: team.name, level: 1 });
  await expect(navbarTitle).toHaveCount(0);
  const edit = workspaceHeader.getByRole('button', { name: 'Team bearbeiten', exact: true });
  async function expectEditAtRight() {
    const toolbar = await workspaceHeader.locator('ion-toolbar.detail-toolbar').boundingBox();
    const button = await edit.boundingBox();
    const inset = toolbar.x + toolbar.width - button.x - button.width;
    expect(inset).toBeGreaterThanOrEqual(0);
    expect(inset).toBeLessThan(32);
  }
  const desktop = page.viewportSize();
  await expectEditAtRight();
  await page.setViewportSize({ width: 390, height: 844 });
  await expectEditAtRight();
  await page.setViewportSize(desktop);
  const content = page.locator('.workspace-content');
  await content.evaluate(async (el) => { const scroller = await el.getScrollElement(); scroller.scrollTop = scroller.scrollHeight; });
  await expect(navbarTitle).toBeVisible();
  await expectEditAtRight();
  const pinned = await page.locator('.team-detail-tabs').boundingBox();
  const nav = await workspaceHeader.boundingBox();
  expect(Math.abs(pinned.y - nav.y - nav.height)).toBeLessThan(3);
  await content.evaluate(async (el) => { (await el.getScrollElement()).scrollTop = 0; });
  await expect(navbarTitle).toHaveCount(0);
  const tabs = page.locator('.team-detail-tabs');
  await expect(tabs.getByText('Statistik', { exact: true })).toBeVisible();
  await expect(tabs.locator('ion-segment-button').nth(1)).toHaveText('Spiele');
  const teamGames = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return url.pathname === '/api/v1/admin/games' && url.searchParams.get('teamId') === team.id;
  });
  await tabs.locator('ion-segment-button').filter({ hasText: 'Spiele' }).first().click();
  await teamGames;
  const panel = page.locator('.team-tab-panel');
  const matchup = panel.locator('header.matchup');
  await expect(matchup.getByText('Jugendliga', { exact: true })).toBeVisible();
  await expect(matchup.locator('.season')).toHaveText(game.seasonLabel);
  await expect(matchup.getByText('LIVE', { exact: true })).toHaveCount(0);
  await expect(panel.locator('ion-card ion-chip')).toHaveCount(0);
  await expect(matchup.locator('.score')).toHaveText('80 : 72');
  const periodRows = matchup.locator('.periods li');
  await expect(periodRows).toHaveText(['20:18', '20:18', '20:18', '20:18']);
  const firstPeriod = await periodRows.nth(0).boundingBox();
  const secondPeriod = await periodRows.nth(1).boundingBox();
  expect(secondPeriod.y).toBeGreaterThanOrEqual(firstPeriod.y + firstPeriod.height);
  expect(secondPeriod.x).toEqual(firstPeriod.x);
  const sides = matchup.locator('.team');
  await expect(sides.first().getByText('Dornbirn Lions', { exact: true })).toBeVisible();
  await expect(sides.first().locator('img')).toHaveAttribute('src', clubLogo);
  await expect(sides.last().getByText('Feldkirch', { exact: true })).toBeVisible();
  await expect(sides.last().locator('.club-mark')).toHaveText('FE');
  await expect(matchup.locator('time')).toHaveAttribute('datetime', game.startsAt);
  await panel.evaluate((element) => {
    const touch = (x) => new Touch({ identifier: 1, target: element, clientX: x, clientY: 180 });
    element.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [touch(60)] }));
    element.dispatchEvent(new TouchEvent('touchend', { bubbles: true, changedTouches: [touch(240)] }));
  });
  const statistics = page.getByRole('table', { name: 'Teamstatistik', exact: true });
  await expect(statistics.getByRole('rowheader')).toHaveText(['All', 'Win', 'Loss', 'Draw']);
  const pfa = statistics.getByRole('button', { name: 'PFA · Erzielte Punkte pro Spiel' });
  await expect(pfa).toHaveText('PFA');
  await pfa.click();
  const pfaHelp = page.getByText('Wie viele Punkte das Team im Schnitt pro Spiel erzielt.', { exact: true });
  await expect(pfaHelp).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(pfaHelp).not.toBeVisible();
  const paa = statistics.getByRole('button', { name: 'PAA · Zugelassene Punkte pro Spiel' });
  await expect(paa).toHaveText('PAA');
  await paa.focus();
  await page.keyboard.press('Enter');
  const paaHelp = page.getByText('Wie viele Punkte das Team im Schnitt pro Spiel kassiert.', { exact: true });
  await expect(paaHelp).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(paaHelp).not.toBeVisible();
  await expect(tabs.getByText('Kader', { exact: true })).toBeVisible();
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
  await editor.getByRole('textbox', { name: 'Kurzname', exact: true }).fill('Lions Roar');
  await editor.locator('input[type="color"]').first().fill('#224466');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    canvas.getContext('2d').fillRect(0, 0, 1, 1);
    return canvas.toDataURL().split(',')[1];
  });
  await editor.locator('.image-field').filter({ has: page.getByRole('button', { name: 'Logo hochladen' }) })
    .locator('input[type="file"]').setInputFiles({
    name: 'roar.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
  });
  await expect(editor.getByRole('button', { name: 'Speichern', exact: true })).toBeDisabled();
  await editor.getByRole('button', { name: 'Ausschnitt übernehmen', exact: true }).click();
  await expect(editor.getByRole('img', { name: 'Logo' })).toHaveAttribute('src', /^data:image\/(png|webp);base64,/);
  const photoField = editor.locator('.image-field').filter({ has: page.getByText('Mannschaftsfoto', { exact: true }) });
  await photoField.locator('input[type="file"]').setInputFiles({
    name: 'team.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
  });
  await expect(editor.getByRole('button', { name: 'Speichern', exact: true })).toBeDisabled();
  await photoField.getByRole('button', { name: 'Ausschnitt übernehmen', exact: true }).click();
  await expect(photoField.getByRole('img')).toHaveAttribute('src', /^data:image\/webp;base64,/);
  const saved = page.waitForRequest((request) =>
    new URL(request.url()).pathname === '/api/v1/admin/teams/team' && request.method() === 'PUT');
  await editor.getByRole('button', { name: 'Speichern', exact: true }).click();
  expect((await saved).postDataJSON()).toMatchObject({
    teamName: 'Dornbirn Lions MU16 Roar', titleOverride: 'Dornbirn Lions MU16 Roar',
    photo: expect.stringMatching(/^data:image\/webp;base64,/),
    shortNameOverride: 'Lions Roar', titlePrefix: null, titleSuffix: null,
    branding: {
      logoMode: 'override', logoUrl: expect.stringMatching(/^data:image\/(png|webp);base64,/),
      primaryColorMode: 'override', primaryColor: '#224466',
      secondaryColorMode: 'inherit', secondaryColor: null,
    },
  });
  await expect(editor).not.toBeVisible();
  await expect(banner).toHaveAttribute('src', /^data:image\/webp;base64,/);
  await expect(page.getByRole('heading', { name: 'Dornbirn Lions MU16 Roar', level: 1 })).toBeVisible();
  await workspaceHeader.getByRole('button', { name: 'Zurück', exact: true }).click();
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
  await clubEditor.getByRole('button', { name: 'Ausschnitt übernehmen', exact: true }).click();
  await expect(clubEditor.getByRole('img', { name: 'Logo' })).toHaveAttribute('src', /^data:image\/(png|webp);base64,/);
  const clubSaved = page.waitForRequest((request) =>
    new URL(request.url()).pathname === '/api/v1/admin/clubs/club' && request.method() === 'PUT');
  await clubEditor.getByRole('button', { name: 'Speichern', exact: true }).click();
  expect((await clubSaved).postDataJSON()).toMatchObject({
    logoUrl: expect.stringMatching(/^data:image\/(png|webp);base64,/),
    primaryColor: '#336699', secondaryColor: '#663399',
  });
  await expect(clubEditor).not.toBeVisible();

  await page.getByText('Wettbewerbe', { exact: true }).click();
  await page.locator('main ion-item').filter({ hasText: 'Jugendliga' }).click();
  await expect(workspaceHeader.getByRole('heading', { name: 'Jugendliga', level: 1 })).toBeVisible();
  await workspaceHeader.getByRole('button', { name: 'Zurück', exact: true }).click();
  await expect(workspaceHeader.getByRole('heading', { name: 'Wettbewerbe', level: 1 })).toBeVisible();

  await page.getByText('Vereine / Teams', { exact: true }).click();
  const clubRow = page.locator('main ion-item').filter({ hasText: 'Feldkirch' });
  const logo = clubRow.locator('img');
  await expect(logo).toBeVisible();
  await expect.poll(() => logo.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  await clubRow.click();
  await expect(workspaceHeader.getByRole('heading', { name: 'Feldkirch', level: 1 })).toBeVisible();
  const addTeam = page.getByRole('button', { name: 'Gegnerteam hinzufügen', exact: true });
  await expect(addTeam).toHaveCount(0);
  await workspaceHeader.getByRole('button', { name: 'Club bearbeiten', exact: true }).click();
  await addTeam.click();
  const newTeamDialog = page.locator('ion-modal.opponent-fullscreen-editor');
  await expect(newTeamDialog.getByRole('heading', { name: 'Gegnerteam hinzufügen', exact: true })).toBeVisible();
  await newTeamDialog.getByRole('button', { name: 'Zurück', exact: true }).click();
  await expect(newTeamDialog).not.toBeVisible();
  await page.locator('.opponent-title-row').getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(addTeam).toHaveCount(0);
  await page.locator('main ion-item').filter({ hasText: 'Feldkirch MU16' }).click();
  const opponentEditor = page.locator('ion-modal.opponent-fullscreen-editor');
  await expect(opponentEditor.getByRole('heading', { name: 'Feldkirch MU16', level: 1 })).toBeVisible();
  const opponentLogo = opponentEditor.getByRole('img', { name: 'Logo', exact: true });
  await expect(opponentLogo).toHaveAttribute('src', clubLogo);
  await expect(opponentEditor.getByText('Logo', { exact: true })).toHaveCount(0);
  const imageBox = await opponentLogo.boundingBox();
  const formBox = await opponentEditor.locator('form').boundingBox();
  expect(imageBox.width).toBeGreaterThan(80);
  expect(Math.abs(imageBox.x + imageBox.width / 2 - formBox.x - formBox.width / 2)).toBeLessThan(2);
  await opponentEditor.getByRole('button', { name: 'Team bearbeiten', exact: true }).click();
  await expect(opponentEditor.getByRole('button', { name: 'Speichern', exact: true })).toBeVisible();
  await opponentEditor.getByRole('button', { name: 'Zurück', exact: true }).click();
  await expect(opponentEditor).not.toBeVisible();

  game.status = 'in_progress';
  await page.getByText('Spiele', { exact: true }).click();
  const gameCard = page.locator('ion-card').filter({ has: page.locator('.matchup') });
  await expect(gameCard.getByRole('button')).toHaveCount(1);
  const live = gameCard.getByText('LIVE', { exact: true });
  await expect(live).toBeVisible();
  const labelBox = await live.boundingBox();
  const scoreBox = await gameCard.locator('.score').boundingBox();
  expect(labelBox.y + labelBox.height).toBeLessThanOrEqual(scoreBox.y);
  expect(Math.abs(labelBox.x + labelBox.width / 2 - scoreBox.x - scoreBox.width / 2)).toBeLessThan(1);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(live).toHaveCSS('animation-name', 'none');
  const openGame = gameCard.getByRole('button', { name: 'Öffnen', exact: true });
  await openGame.click();
  const gameEditor = page.locator('ion-modal.game-editor');
  await expect(gameEditor.getByRole('heading', { name: 'Dornbirn Lions – Feldkirch', level: 1 })).toBeVisible();
  const editGame = gameEditor.locator('ion-header ion-buttons[slot="end"]').getByRole('button', { name: 'Bearbeiten' });
  await expect(editGame).toBeVisible();
  await expect(gameEditor.locator('ion-input, ion-toggle, ion-textarea')).toHaveCount(0);
  await gameEditor.locator('ion-segment-button').filter({ hasText: 'Ergebnis' }).click();
  await expect(gameEditor.locator('.score')).toHaveText('80 : 72');
  await expect(gameEditor.locator('ion-input')).toHaveCount(0);
  const periodTable = gameEditor.getByRole('table', { name: 'Ergebnis' });
  await expect(periodTable.getByRole('columnheader')).toHaveText(['Quarter', 'Dornbirn Lions', 'Feldkirch']);
  await expect(periodTable.locator('tbody tr').first().locator('td')).toHaveText(['20', '18']);
  await editGame.click();
  await expect(editGame).toHaveCount(0);
  await gameEditor.locator('ion-segment-button').filter({ hasText: 'Ergebnis' }).click();
  const periods = periodTable.locator('tbody tr');
  await expect(periods.getByRole('rowheader')).toHaveText(['1', '2', '3', '4']);
  await expect(periods.locator('ion-select')).toHaveCount(0);
  const removePeriod = gameEditor.getByRole('button', { name: 'Letzte Periode entfernen' });
  await expect(removePeriod).toHaveCount(0);
  await gameEditor.getByRole('button', { name: 'Periode hinzufügen' }).click();
  await expect(periods.last().getByRole('rowheader')).toHaveText('OT1');
  await removePeriod.click();
  await expect(periods).toHaveCount(4);
  await expect(removePeriod).toHaveCount(0);
  await gameEditor.getByRole('button', { name: 'Zurück', exact: true }).click();
  await expect(gameEditor).not.toBeVisible();
  await expect(openGame).toBeVisible();
  await openGame.click();
  await expect(editGame).toBeVisible();
  await expect(gameEditor.locator('ion-input')).toHaveCount(0);
});

test('club selection shows the saved logo or the club initials', async ({ page }) => {
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/providers')) return route.fulfill({ json: { google: true } });
    if (path.endsWith('/me')) return route.fulfill({ json: {
      userId: 'manager', systemAdmin: false, clubRoles: [
        { clubId: 'tigers', clubName: 'Tigers', logoUrl: clubLogo, role: 'manager' },
        { clubId: 'bulls', clubName: 'Bulls', logoUrl: null, role: 'editor' },
      ],
    } });
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto('/');
  const logo = page.locator('main ion-item').filter({ hasText: 'Tigers' }).locator('img');
  await expect(logo).toBeVisible();
  await expect.poll(() => logo.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator('main ion-item').filter({ hasText: 'Bulls' }).locator('.club-mark')).toHaveText('BU');
});
