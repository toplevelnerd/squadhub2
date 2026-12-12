import { test, expect } from '@playwright/test';

const profile = (id, firstName = 'Anna') => ({ id, firstName, lastName: 'Muster', homeClubId: 'club',
  loanHomeClubId: null, birthDate: null, nationality: null, portraitUrl: null, email: null, phone: null, biography: null, published: false });
const playerEditor = (page) => page.locator('ion-modal.fullscreen-player-profile');
const field = (editor, name) => editor.getByRole(name === 'Trikotnummer' ? 'spinbutton' : 'textbox', { name, exact: true });
const assignmentEditor = (page) => page.locator('ion-modal.roster-assignment-editor');
const openAssignment = (page) => page.getByRole('button', { name: 'Spieler zum Saisonkader hinzufügen', exact: true }).click();
const save = (page) => playerEditor(page).getByRole('button', { name: 'Spieler speichern', exact: true });
const editProfile = (page) => playerEditor(page).getByRole('button', { name: 'Spieler bearbeiten', exact: true });

async function setup(page, { failAssignment = false, role = 'manager', empty = false, failAgeRules = false, tab = 'players', extraMetrics = [], playerChart = {}, gameScores = [[66, 52]] } = {}) {
  const players = [profile('existing'), profile('candidate', 'Ben')];
  const roster = empty ? [] : [{ playerId: 'existing', firstName: 'Anna', lastName: 'Muster',
    jerseyNumber: 7, position: 'Guard', portraitUrl: null, primary: false }];
  const calls = [];
  let assignmentFailed = false;
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const body = req.method() === 'GET' ? null : req.postDataJSON();
    calls.push({ method: req.method(), path: url.pathname, query: url.search, body });
    const respond = (json, status = 200) => route.fulfill({ status, json });
    const current = { id: 'season', label: 'Laufende Saison', startsOn: '2020-01-01', endsOn: '2100-01-01', timezone: 'Europe/Zurich' };
    const past = { id: 'past', label: 'Vergangene Saison', startsOn: '2019-01-01', endsOn: '2020-01-01', timezone: 'Europe/Zurich' };
    const unrelated = { ...past, id: 'unrelated', label: 'Andere Saison' };
    if (url.pathname === '/api/v1/seasons') return respond({ items: [current, past, unrelated] });
    if (url.pathname.endsWith('/statistics-options')) return respond({ items: [
      { ...current, editions: [
        { id: 'league', name: 'Liga', kind: 'league', phases: [{ id: 'playoff', name: 'Finalserie', kind: 'playoff' }] },
        { id: 'friendly', name: 'Testserie', kind: 'friendly', phases: [] },
      ] },
      { ...past, editions: [{ id: 'cup', name: 'Pokal', kind: 'cup', phases: [] }] },
    ] });
    if (url.pathname.endsWith('/roster-age-rules')) return failAgeRules
      ? respond({ error: { code: 'TEMPORARY_FAILURE' } }, 503) : respond({ items: [] });
    if (url.pathname.endsWith('/opponents')) return respond({ items: [
      { id: 'loan-club', name: 'Gastverein', active: true, teams: [] },
    ] });
    if (url.pathname.endsWith('/roster')) return respond({ items: roster });
    if (url.pathname === '/api/v1/competitions') return respond({ items: [
      { competitionSeasonId: 'unrelated-league', sportCode: 'basketball', kind: 'league', name: 'Fremde Liga' },
    ] });
    if (url.pathname.endsWith('/results/summary')) {
      if (url.searchParams.has('playerId')) return respond({ playerMetric: 'points', playerSeries: [], ...playerChart });
      const emptyScore = { played: 0, forPerGame: null, againstPerGame: null };
      const hasResults = url.searchParams.get('competitionSeasonId') !== 'league';
      const win = hasResults ? { played: 1, forPerGame: 66, againstPerGame: 52 } : emptyScore;
      return respond({
        scoring: { overall: win, win, loss: emptyScore, draw: emptyScore },
        streaks: { current: null, longest: { win: win.played, loss: 0, draw: 0 } },
        recent: [],
        series: hasResults ? gameScores.map(([scored, conceded], i) => ({
          gameId: String(i), scored, conceded, startsAt: '2026-12-' + (10 + i) + 'T18:00:00Z',
        })) : [],
      });
    }
    if (url.pathname.endsWith('/player-statistics')) {
      const points = url.searchParams.get('phaseId') === 'playoff' ? 12 :
        url.searchParams.get('matchScope') === 'friendly' ? 30 : 40;
      return respond({ metrics: [{ code: 'points', label: 'Punkte', unit: 'count' }, ...extraMetrics],
        values: [{ playerId: 'existing', code: 'points', games: 1, total: points, average: points }] });
    }
    if (url.pathname.endsWith('/team-history')) return respond({ items: [
      { teamId: 'team', teamName: 'Testverein U16 Pride', seasonId: 'season', seasonLabel: 'Laufende Saison', primary: false, past: false },
    ] });
    if (url.pathname.endsWith('/primary-team')) return respond({});
    if (url.pathname === '/api/v1/admin/clubs/club/players') {
      if (req.method() === 'POST') {
        const created = { ...profile('created'), ...body };
        players.push(created);
        return respond(created, 201);
      }
      return respond({ items: players, page: { limit: 100, offset: 0, nextOffset: null } });
    }
    if (url.pathname === '/api/v1/admin/roster/memberships') {
      if (failAssignment && !assignmentFailed) {
        assignmentFailed = true;
        return respond({ error: { code: 'TEMPORARY_FAILURE' } }, 503);
      }
      const player = players.find((p) => p.id === body.playerId);
      roster.push({ playerId: player.id, firstName: player.firstName, lastName: player.lastName,
        jerseyNumber: body.jerseyNumber, position: body.position, portraitUrl: null, primary: false });
      return respond(body, 201);
    }
    const player = players.find((p) => url.pathname === '/api/v1/admin/players/' + p.id);
    if (player) {
      if (req.method() === 'PUT') {
        Object.assign(player, body);
        for (const entry of roster) if (entry.playerId === player.id) {
          entry.firstName = player.firstName;
          entry.lastName = player.lastName;
        }
      }
      return respond(player);
    }
    return respond({ error: { code: 'NOT_FOUND' } }, 404);
  });
  await page.goto('/tests/team-players.html?' + new URLSearchParams({ role, tab }));
  if (tab === 'players') await expect(page.getByRole('heading', { name: 'Saison-Kader', exact: true })).toBeVisible();
  await expect(page.locator('ion-spinner')).toHaveCount(0);
  return calls;
}

test('the mobile team chart keeps its card when a filter has no played games', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await setup(page, { tab: 'dashboard' });
  const chart = page.locator('.stats-chart');
  const graph = chart.getByRole('img', { name: 'Spielverlauf des Teams' });
  await expect(graph).toBeVisible();
  await expect(graph.locator('svg')).toBeVisible();
  const bounds = await graph.boundingBox();
  await graph.click({ position: { x: Math.floor(bounds.width / 2), y: Math.floor(bounds.height / 3) } });
  await expect(graph.getByText('66', { exact: true })).toBeVisible();
  await expect(graph.getByText('52', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Statistikfilter', exact: true }).click();
  await page.locator('.statistics-filters ion-select').nth(2).click();
  await page.getByRole('radio', { name: 'Liga', exact: true }).click();
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await expect(chart.getByText('In dieser Saison gibt es noch keine gespielten Resultate.')).toBeVisible();
  await expect(graph).toHaveCount(0);
  expect((await chart.boundingBox()).height).toBeGreaterThanOrEqual(224);
});

test('player chart names the player once and toggles game metrics by opponent', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 720 });
  await setup(page, { tab: 'playerStats', playerChart: {
    playerMetrics: [{ code: 'points', label: 'Points', unit: 'count' },
      { code: 'minutes', label: 'Minutes played', unit: 'minutes' }],
    playerSeries: [{ gameId: 'g1', startsAt: '2026-10-24T16:15:00Z', opponent: 'Wolves',
      value: 0, measurements: { points: 0, minutes: 23 } }],
  } });
  const graph = page.getByRole('img', { name: 'Anna Muster', exact: true });
  await expect(graph).toBeVisible();
  const bounds = await graph.boundingBox();
  const showGame = () => graph.click({ position: { x: Math.floor(bounds.width / 2), y: 50 } });
  await showGame();
  await expect(graph.getByText('Wolves', { exact: true })).toBeVisible();
  await expect(graph.getByText('Punkte: 0', { exact: true })).toBeVisible();
  await expect(graph.getByText('Minuten: 23 min', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Minuten', exact: true }).click();
  await showGame();
  await expect(graph.getByText('Punkte: 0', { exact: true })).toBeVisible();
  await expect(graph.getByText('Minuten: 23 min', { exact: true })).toHaveCount(0);
});

test('a mobile swipe scrolls the player legend without switching metrics', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 720 });
  const metrics = Array.from({ length: 8 }, (_, i) => ({
    code: 'custom_' + i, label: 'Messwert ' + i, unit: 'count',
  }));
  await setup(page, { tab: 'playerStats', playerChart: {
    playerMetrics: metrics,
    playerSeries: [{ gameId: 'g', startsAt: '2026-10-24T16:15:00Z', opponent: 'Wolves',
      measurements: Object.fromEntries(metrics.map(({ code }, i) => [code, i])) }],
  } });
  const legend = page.getByRole('group', { name: 'Anna Muster' });
  await expect(legend.getByRole('button', { pressed: true })).toHaveCount(8);
  await legend.scrollIntoViewIfNeeded();
  const box = await legend.boundingBox();
  const x = box.x + box.width - 20;
  const y = box.y + box.height / 2;
  const session = await context.newCDPSession(page);
  await session.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let step = 1; step <= 8; step++) {
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove',
      touchPoints: [{ x: x - step * (box.width - 50) / 8, y }] });
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => legend.evaluate((el) => el.scrollLeft)).toBeGreaterThan(30);
  await expect(legend.getByRole('button', { pressed: true })).toHaveCount(8);
  const last = legend.getByRole('button', { name: 'Messwert 7' });
  await last.click();
  await expect(last).toHaveAttribute('aria-pressed', 'false');
  await last.click();
  await expect(last).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.game-trend svg').getByText(/^\d+\s*\/\s*\d+$/)).toHaveCount(0);
});

test('team chart cycles on swipe and shows signed win and loss margins', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await setup(page, { tab: 'dashboard', gameScores: [[80, 72], [72, 80], [75, 75]] });
  const chart = page.locator('.stats-chart');
  async function swipe() {
    await chart.evaluate((target) => {
      const start = new Touch({ identifier: 0, target, clientX: 250, clientY: 100 });
      const end = new Touch({ identifier: 0, target, clientX: 100, clientY: 105 });
      target.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [start] }));
      target.dispatchEvent(new TouchEvent('touchend', { bubbles: true, changedTouches: [end] }));
    });
  }
  await swipe();
  const bars = chart.getByRole('img', { name: 'Punktedifferenz pro Spiel' });
  const win = bars.locator('svg path[fill="#34846a"]').first();
  const loss = bars.locator('svg path[fill="#cd5b68"]').first();
  expect((await win.boundingBox()).y).toBeLessThan((await loss.boundingBox()).y);
  await win.click();
  await expect(bars.getByText('+8', { exact: true })).toBeVisible();
  await loss.click();
  await expect(bars.getByText('-8', { exact: true })).toBeVisible();
  await swipe();
  await expect(chart.getByRole('img', { name: 'Spielverlauf des Teams' })).toBeVisible();
  await chart.getByRole('button', { name: 'Vorheriges Diagramm' }).click();
  await expect(bars).toBeVisible();
});

test('team player statistics disclose only team filters and reset them when the season changes', async ({ page }) => {
  const calls = await setup(page, { tab: 'playerStats' });
  const filterButton = page.getByRole('button', { name: 'Statistikfilter', exact: true });
  const summary = page.locator('.filter-summary p');
  const filters = page.locator('.statistics-filters ion-select');
  const season = filters.nth(0);
  const scope = filters.nth(1);
  const competition = filters.nth(2);
  const cell = page.getByRole('row').filter({ hasText: 'Anna Muster' }).getByRole('cell');
  const chart = page.locator('.stats-chart');
  await expect(chart.getByText('Keine Werte für diese Kennzahl erfasst.')).toBeVisible();
  expect((await chart.boundingBox()).height).toBeGreaterThanOrEqual(224);
  await expect(cell).toHaveText('40');
  await expect(summary).toHaveText('Laufende Saison · Alle Wettbewerbe · Pflichtspiele');
  expect(await summary.evaluate((element) =>
    Boolean(element.compareDocumentPosition(document.querySelector('table')) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  await expect(season).not.toBeVisible();
  await filterButton.click();
  await expect(season).toBeVisible();
  await expect(season.locator('ion-select-option')).toHaveText(['Laufende Saison', 'Vergangene Saison']);
  await expect(scope.locator('ion-select-option')).toHaveText(['Pflichtspiele', 'Testspiele', 'Playoffs']);
  await expect(competition.locator('ion-select-option')).toHaveText(['Alle Wettbewerbe', 'Liga']);
  await competition.click();
  await page.getByRole('radio', { name: 'Liga', exact: true }).click();
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await expect(scope.locator('ion-select-option')).toHaveText(['Pflichtspiele', 'Testspiele', 'Finalserie']);
  await scope.click();
  await page.getByRole('radio', { name: 'Finalserie', exact: true }).click();
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await expect(cell).toHaveText('12');
  await expect(summary).toHaveText('Laufende Saison · Liga · Finalserie');
  const phaseCall = calls.filter(({ path }) => path.endsWith('/player-statistics')).at(-1);
  expect(new URLSearchParams(phaseCall.query).get('competitionSeasonId')).toBe('league');
  expect(new URLSearchParams(phaseCall.query).get('phaseId')).toBe('playoff');
  await filterButton.click();
  await expect(season).not.toBeVisible();
  await expect(summary).toHaveText('Laufende Saison · Liga · Finalserie');
  await filterButton.click();

  await scope.click();
  await page.getByRole('radio', { name: 'Testspiele', exact: true }).click();
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await expect(cell).toHaveText('30');
  await expect(competition.locator('ion-select-option')).toHaveText(['Alle Wettbewerbe', 'Testserie']);
  const friendlyCall = new URLSearchParams(calls.filter(({ path }) => path.endsWith('/player-statistics')).at(-1).query);
  expect(friendlyCall.get('matchScope')).toBe('friendly');
  expect(friendlyCall.has('phaseId')).toBe(false);
  expect(friendlyCall.has('competitionSeasonId')).toBe(false);

  await season.click();
  await page.getByRole('radio', { name: 'Vergangene Saison', exact: true }).click();
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await expect(summary).toHaveText('Vergangene Saison · Alle Wettbewerbe · Pflichtspiele');
  await expect(competition.locator('ion-select-option')).toHaveText(['Alle Wettbewerbe', 'Pokal']);
  await expect(scope.locator('ion-select-option')).toHaveText(['Pflichtspiele']);
  await expect(cell).toHaveText('40');
  expect(calls.some(({ path }) => path === '/api/v1/competitions')).toBe(false);
});

for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 1000 }]) {
  test(`Players is an Ionic list with number and chevron; profile editing works at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const calls = await setup(page);
    const item = page.locator('ion-item').filter({ hasText: 'Anna Muster' });
    await expect(item).toContainText('#7');
    await expect(item.locator('ion-icon.item-detail-icon')).toBeVisible();
    await expect(page.locator('ion-input')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Primary', exact: true })).toHaveCount(0);
    await item.click();
    await expect(playerEditor(page)).toBeVisible();
    const header = playerEditor(page).locator('ion-header .detail-toolbar');
    await expect(header.getByRole('heading', { name: 'Anna Muster', level: 1 })).toBeVisible();
    await expect(header.getByRole('button', { name: 'Zurück', exact: true })).toBeVisible();
    await expect(header.getByRole('button', { name: 'Schließen', exact: true })).toHaveCount(0);
    await expect(field(playerEditor(page), 'Vorname')).toHaveValue('Anna');
    await expect(field(playerEditor(page), 'Vorname')).toHaveAttribute('readonly', '');
    await editProfile(page).click();
    await field(playerEditor(page), 'Vorname').fill('Anne');
    await save(page).click();
    await expect(playerEditor(page)).not.toBeVisible();
    await expect(page.getByText('Anne Muster', { exact: true })).toBeVisible();
    expect(calls.filter((c) => c.method === 'PUT' && c.path.endsWith('/existing'))).toHaveLength(1);
  });
}

test('a player photo is cropped to portrait format and saved with the profile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const calls = await setup(page);
  await page.locator('ion-item').filter({ hasText: 'Anna Muster' }).click();
  await editProfile(page).click();
  const source = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 80;
    const context = canvas.getContext('2d');
    context.fillStyle = '#ff0000';
    context.fillRect(0, 0, 80, 80);
    context.fillStyle = '#0000ff';
    context.fillRect(80, 0, 80, 80);
    return canvas.toDataURL().split(',')[1];
  });
  const editor = playerEditor(page);
  const file = { name: 'anna.png', mimeType: 'image/png', buffer: Buffer.from(source, 'base64') };
  await editor.locator('input[type="file"]').setInputFiles(file);
  const preview = editor.locator('canvas[aria-label="Vorschau des Bildausschnitts"]');
  await expect(preview).toBeVisible();
  await expect(save(page)).toBeDisabled();
  await editor.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(editor.getByRole('img', { name: 'Spielerfoto' })).toHaveCount(0);
  await editor.locator('input[type="file"]').setInputFiles(file);
  for (let step = 0; step < 20; step += 1) await preview.press('ArrowRight');
  await editor.getByRole('button', { name: 'Ausschnitt übernehmen', exact: true }).click();
  const photo = editor.getByRole('img', { name: 'Spielerfoto' });
  await expect(photo).toHaveAttribute('src', /^data:image\/(png|webp);base64,/);
  const sourceUrl = await photo.getAttribute('src');
  const [width, height, red, , blue] = await page.evaluate(async (url) => {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return [canvas.width, canvas.height, ...context.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data];
  }, sourceUrl);
  expect(width / height).toBe(4 / 5);
  expect(red).toBeGreaterThan(200);
  expect(blue).toBeLessThan(50);
  await save(page).click();
  await expect(editor).not.toBeVisible();
  expect(calls.find((call) => call.method === 'PUT' && call.path.endsWith('/existing')).body.portraitUrl).toBe(sourceUrl);
  await page.locator('ion-item').filter({ hasText: 'Anna Muster' }).click();
  await expect(editor.getByRole('img', { name: 'Spielerfoto' })).toHaveAttribute('src', sourceUrl);
});

async function choosePlayer(page, name) {
  await assignmentEditor(page).locator('ion-select').click();
  await page.getByRole('radio', { name, exact: true }).click();
  await page.getByRole('button', { name: 'OK', exact: true }).click();
}
const addPlayer = (page) => assignmentEditor(page).getByRole('button', { name: 'Spieler hinzufügen', exact: true });

test('Plus opens the assignment directly and saves player, jersey and position', async ({ page }) => {
  const calls = await setup(page);
  await expect(page.locator('ion-input')).toHaveCount(0);
  await openAssignment(page);
  const form = assignmentEditor(page);
  await expect(form).toBeVisible();
  await expect(playerEditor(page)).not.toBeVisible();
  await expect(form.locator('ion-select-option')).toHaveText(['Ben Muster']);
  await expect(form.locator('ion-input')).toHaveCount(2);
  await choosePlayer(page, 'Ben Muster');
  await field(form, 'Trikotnummer').fill('0');
  await field(form, 'Position').fill('Center');
  await addPlayer(page).click();
  await expect(form).not.toBeVisible();
  const entry = page.locator('ion-item').filter({ hasText: 'Ben Muster' });
  await expect(entry.locator('h2')).toHaveText('Ben Muster');
  await expect(entry.locator('p')).toHaveText('#0 · Center');
  await expect(entry.locator('.player-avatar')).toHaveText('BM');
  expect(calls.find((c) => c.path.endsWith('/memberships')).body).toEqual({
    playerId: 'candidate', teamId: 'team', seasonId: 'season', jerseyNumber: 0, position: 'Center',
  });
  expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
});

test('assignment errors keep the selection and fields for a retry', async ({ page }) => {
  const calls = await setup(page, { failAssignment: true });
  await openAssignment(page);
  await choosePlayer(page, 'Ben Muster');
  await field(assignmentEditor(page), 'Trikotnummer').fill('22');
  await addPlayer(page).click();
  await expect(assignmentEditor(page).getByRole('alert')).toContainText('TEMPORARY_FAILURE');
  await expect(field(assignmentEditor(page), 'Trikotnummer')).toHaveValue('22');
  await addPlayer(page).click();
  await expect(assignmentEditor(page)).not.toBeVisible();
  expect(calls.filter((c) => c.path.endsWith('/memberships')).map((c) => c.body.jerseyNumber)).toEqual([22, 22]);
});

test('loan player switch controls the home club and saves the link in the profile', async ({ page }) => {
  const calls = await setup(page);
  const editor = playerEditor(page);
  await page.getByText('Anna Muster', { exact: true }).click();
  await editProfile(page).click();
  const loanSwitch = editor.locator('ion-toggle').filter({ hasText: 'Leihspieler' });
  const homeClub = editor.locator('ion-select');
  await expect(homeClub).toHaveCount(0);
  await loanSwitch.click();
  await expect(homeClub).toBeVisible();
  await expect(save(page)).toBeDisabled();
  await homeClub.click();
  await page.getByRole('radio', { name: 'Gastverein', exact: true }).click();
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await save(page).click();
  await expect(editor).not.toBeVisible();
  await page.getByText('Anna Muster', { exact: true }).click();
  await expect(homeClub).toHaveJSProperty('value', 'loan-club');
  await editProfile(page).click();
  await loanSwitch.click();
  await expect(homeClub).toHaveCount(0);
  await save(page).click();
  await expect(editor).not.toBeVisible();
  expect(calls.filter((c) => c.method === 'PUT').map((c) => c.body.loanHomeClubId)).toEqual(['loan-club', null]);
});

test('read-only club editors can open a profile but cannot create or edit player master data', async ({ page }) => {
  const calls = await setup(page, { role: 'editor' });
  await expect(page.getByRole('button', { name: 'Spieler zum Saisonkader hinzufügen', exact: true })).toHaveCount(0);
  await page.getByText('Anna Muster', { exact: true }).click();
  await expect(field(playerEditor(page), 'Vorname')).toHaveAttribute('readonly', '');
  await expect(save(page)).toHaveCount(0);
  await expect(editProfile(page)).toHaveCount(0);
  expect(calls.some((c) => c.method !== 'GET')).toBe(false);
});


test('assigning in a selected past season preserves the season and targets its roster', async ({ page }) => {
  const calls = await setup(page, { empty: true });
  await page.locator('ion-select').click();
  await page.getByRole('radio', { name: 'Vergangene Saison' }).click();
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await openAssignment(page);
  await choosePlayer(page, 'Ben Muster');
  await addPlayer(page).click();
  await expect(assignmentEditor(page)).not.toBeVisible();
  expect(calls.find((c) => c.path.endsWith('/memberships')).body.seasonId).toBe('past');
  await expect(page.locator('ion-select').first()).toHaveJSProperty('value', 'past');
});

test('primary-team maintenance is available inside player details only', async ({ page }) => {
  const calls = await setup(page);
  await expect(page.getByRole('button', { name: 'Primary', exact: true })).toHaveCount(0);
  await page.getByText('Anna Muster', { exact: true }).click();
  await playerEditor(page).locator('ion-segment-button').filter({ hasText: 'Teams' }).click();
  await playerEditor(page).getByRole('button', { name: 'Hauptteam', exact: true }).click();
  await expect.poll(() => calls.filter((c) => c.path.endsWith('/primary-team')).length).toBe(1);
  expect(calls.find((c) => c.path.endsWith('/primary-team')).body).toEqual({ teamId: 'team', seasonId: 'season' });
});


test('assignment remains blocked when eligibility rules could not load', async ({ page }) => {
  const calls = await setup(page, { failAgeRules: true });
  await openAssignment(page);
  await expect(assignmentEditor(page).getByRole('alert')).toBeVisible();
  await expect(addPlayer(page)).toBeDisabled();
  expect(calls.filter((c) => c.path.endsWith('/memberships'))).toHaveLength(0);
});

test('horizontal scrolling leaves just the number in a narrower pinned player column', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const extraMetrics = Array.from({ length: 8 }, (_, i) => ({ code: 'm' + i, label: 'Metric ' + i, unit: 'count' }));
  await setup(page, { tab: 'playerStats', extraMetrics });
  const scroller = page.locator('.stats-scroll');
  const player = scroller.getByRole('rowheader');
  await expect(player).toContainText('Anna Muster');
  const expanded = await player.boundingBox();
  const name = player.locator('.player-name');
  const number = player.locator('small');
  const fontSize = locator => locator.evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  const fullSize = await fontSize(name);
  const smallNumber = await fontSize(number);
  await scroller.evaluate(el => { el.scrollLeft = 25; });
  await expect.poll(() => fontSize(name)).toBeLessThan(fullSize);
  await expect(name).toHaveCSS('opacity', '1');
  expect(await fontSize(number)).toBe(smallNumber);
  await scroller.evaluate(el => { el.scrollLeft = 80; });
  await expect.poll(() => name.evaluate(el => Number(getComputedStyle(el).opacity))).toBeLessThan(1);
  expect(await name.evaluate(el => Number(getComputedStyle(el).opacity))).toBeGreaterThan(0);
  const middleNumber = await fontSize(number);
  expect(middleNumber).toBeGreaterThan(smallNumber);
  await scroller.evaluate(el => { el.scrollLeft = 160; });
  await expect(player).toHaveText('#7');
  expect(await fontSize(number)).toBeGreaterThan(middleNumber);
  const compact = await player.boundingBox();
  expect(compact.width).toBeLessThan(expanded.width);
  expect(Math.abs(compact.x - expanded.x)).toBeLessThan(2);
  await expect(player.getByRole('button', { name: 'Anna Muster #7' })).toBeVisible();
  await scroller.evaluate(el => { el.scrollLeft = 0; });
  await expect(player).toContainText('Anna Muster');
});
