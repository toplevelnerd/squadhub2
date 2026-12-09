import { test, expect } from '@playwright/test';

const profile = (id, firstName = 'Anna') => ({ id, firstName, lastName: 'Muster', homeClubId: 'club',
  birthDate: null, nationality: null, portraitUrl: null, email: null, phone: null, biography: null, published: false });
const playerEditor = (page) => page.locator('ion-modal.fullscreen-player-profile');
const field = (editor, name) => editor.locator(`ion-input[label="${name}"] input`);
const save = (page) => playerEditor(page).getByRole('button', { name: 'Spieler speichern', exact: true });

async function setup(page, { failAssignment = false, role = 'manager', empty = false, failAgeRules = false } = {}) {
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
    if (url.pathname === '/api/v1/seasons') return respond({ items: [
      { id: 'season', label: 'Laufende Saison', startsOn: '2020-01-01', endsOn: '2100-01-01', timezone: 'Europe/Zurich' },
      { id: 'past', label: 'Vergangene Saison', startsOn: '2019-01-01', endsOn: '2020-01-01', timezone: 'Europe/Zurich' },
    ] });
    if (url.pathname.endsWith('/roster-age-rules')) return failAgeRules
      ? respond({ error: { code: 'TEMPORARY_FAILURE' } }, 503) : respond({ items: [] });
    if (url.pathname.endsWith('/roster')) return respond({ items: roster });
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
    if (url.pathname === '/api/v1/admin/roster/requests') return respond({ requestId: 'request' }, 201);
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
  await page.goto('/tests/team-players.html?role=' + role);
  await expect(page.getByRole('heading', { name: 'Saison-Kader', exact: true })).toBeVisible();
  await expect(page.locator('ion-spinner')).toHaveCount(0);
  return calls;
}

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
    await expect(field(playerEditor(page), 'Vorname')).toHaveValue('Anna');
    await field(playerEditor(page), 'Vorname').fill('Anne');
    await save(page).click();
    await expect(playerEditor(page)).not.toBeVisible();
    await expect(page.getByText('Anne Muster', { exact: true })).toBeVisible();
    expect(calls.filter((c) => c.method === 'PUT' && c.path.endsWith('/existing'))).toHaveLength(1);
  });
}

test('Plus opens a blank form, creates and assigns the player; opening it again clears the form', async ({ page }) => {
  const calls = await setup(page, { empty: true });
  await page.getByRole('button', { name: 'Spieler anlegen', exact: true }).click();
  const editor = playerEditor(page);
  await expect(field(editor, 'Vorname')).toHaveValue('');
  await expect(field(editor, 'Nachname')).toHaveValue('');
  await field(editor, 'Vorname').fill('Chris');
  await field(editor, 'Nachname').fill('Neu');
  await field(editor, 'Trikotnummer').fill('0');
  await field(editor, 'Position').fill('Center');
  await save(page).click();
  await expect(editor).not.toBeVisible();
  await expect(page.getByText('Chris Neu', { exact: true })).toBeVisible();
  expect(calls.find((c) => c.path.endsWith('/memberships')).body).toEqual({
    playerId: 'created', teamId: 'team', seasonId: 'season', jerseyNumber: 0, position: 'Center',
  });
  await page.getByRole('button', { name: 'Spieler anlegen', exact: true }).click();
  await expect(field(editor, 'Vorname')).toHaveValue('');
  await expect(field(editor, 'Trikotnummer')).toHaveValue('');
  await editor.getByRole('button', { name: 'Schließen', exact: true }).first().click();
  await expect(editor).not.toBeVisible();
});

test('assignment failure keeps the form and retry reuses the created player instead of creating a duplicate', async ({ page }) => {
  const calls = await setup(page, { failAssignment: true });
  await page.getByRole('button', { name: 'Spieler anlegen', exact: true }).click();
  await field(playerEditor(page), 'Vorname').fill('Chris');
  await field(playerEditor(page), 'Nachname').fill('Neu');
  await save(page).click();
  await expect(playerEditor(page).getByRole('alert')).toContainText('Der Spieler wurde angelegt');
  await expect(save(page)).toBeEnabled();
  await save(page).click();
  await expect(playerEditor(page)).not.toBeVisible();
  expect(calls.filter((c) => c.method === 'POST' && c.path === '/api/v1/admin/clubs/club/players')).toHaveLength(1);
  expect(calls.filter((c) => c.path.endsWith('/memberships'))).toHaveLength(2);
});

test('existing-player assignment stays in a separate view and returns to the clean list', async ({ page }) => {
  const calls = await setup(page);
  await page.getByRole('button', { name: 'Spieler anlegen', exact: true }).click();
  await playerEditor(page).getByRole('button', { name: 'Vorhandenen Spieler zuordnen', exact: true }).click();
  const assignment = page.locator('ion-modal.roster-assignment-editor');
  await expect(assignment).toBeVisible();
  await expect(playerEditor(page)).not.toBeVisible();
  await assignment.locator('ion-select').click();
  await page.getByRole('radio', { name: 'Ben Muster' }).click();
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await assignment.getByRole('button', { name: 'Eigenen Spieler zuordnen', exact: true }).click();
  await expect(assignment).not.toBeVisible();
  await expect(page.getByText('Ben Muster', { exact: true })).toBeVisible();
  await expect(page.locator('ion-input')).toHaveCount(0);
  expect(calls.find((c) => c.path.endsWith('/memberships')).body.playerId).toBe('candidate');
});

test('read-only club editors can open a profile but cannot create or edit player master data', async ({ page }) => {
  const calls = await setup(page, { role: 'editor' });
  await expect(page.getByRole('button', { name: 'Spieler anlegen', exact: true })).toHaveCount(0);
  await page.getByText('Anna Muster', { exact: true }).click();
  await expect(field(playerEditor(page), 'Vorname')).toHaveAttribute('readonly', '');
  await expect(save(page)).toHaveCount(0);
  expect(calls.some((c) => c.method !== 'GET')).toBe(false);
});


test('creating in a selected past season preserves the season and targets its roster', async ({ page }) => {
  const calls = await setup(page);
  await page.locator('ion-select').click();
  await page.getByRole('radio', { name: 'Vergangene Saison' }).click();
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await page.getByRole('button', { name: 'Spieler anlegen', exact: true }).click();
  await field(playerEditor(page), 'Vorname').fill('Chris');
  await field(playerEditor(page), 'Nachname').fill('Neu');
  await save(page).click();
  await expect(playerEditor(page)).not.toBeVisible();
  expect(calls.find((c) => c.path.endsWith('/memberships')).body.seasonId).toBe('past');
  await expect(page.locator('ion-select').first()).toHaveJSProperty('value', 'past');
});

test('primary-team maintenance is available inside player details only', async ({ page }) => {
  const calls = await setup(page);
  await expect(page.getByRole('button', { name: 'Primary', exact: true })).toHaveCount(0);
  await page.getByText('Anna Muster', { exact: true }).click();
  await playerEditor(page).locator('ion-segment-button[value="teams"]').click();
  await playerEditor(page).getByRole('button', { name: 'Hauptteam', exact: true }).click();
  await expect.poll(() => calls.filter((c) => c.path.endsWith('/primary-team')).length).toBe(1);
  expect(calls.find((c) => c.path.endsWith('/primary-team')).body).toEqual({ teamId: 'team', seasonId: 'season' });
});


test('cross-club assignment still requests approval and never directly assigns a foreign player', async ({ page }) => {
  const calls = await setup(page);
  await page.getByRole('button', { name: 'Spieler anlegen', exact: true }).click();
  await playerEditor(page).getByRole('button', { name: 'Vorhandenen Spieler zuordnen', exact: true }).click();
  const assignment = page.locator('ion-modal.roster-assignment-editor');
  await field(assignment, 'Fremde Spieler-ID').fill('foreign-player');
  await assignment.getByRole('button', { name: 'Freigabe anfordern', exact: true }).click();
  await expect(assignment).not.toBeVisible();
  expect(calls.filter((c) => c.path.endsWith('/memberships'))).toHaveLength(0);
  expect(calls.find((c) => c.path.endsWith('/roster/requests')).body.playerId).toBe('foreign-player');
});

test('existing-player assignment remains blocked when eligibility rules could not load', async ({ page }) => {
  const calls = await setup(page, { failAgeRules: true });
  await page.getByRole('button', { name: 'Spieler anlegen', exact: true }).click();
  await playerEditor(page).getByRole('button', { name: 'Vorhandenen Spieler zuordnen', exact: true }).click();
  const assignment = page.locator('ion-modal.roster-assignment-editor');
  await expect(assignment.getByRole('alert')).toBeVisible();
  await expect(assignment.getByRole('button', { name: 'Eigenen Spieler zuordnen', exact: true })).toBeDisabled();
  expect(calls.filter((c) => c.path.endsWith('/memberships'))).toHaveLength(0);
});
