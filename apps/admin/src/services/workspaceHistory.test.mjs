import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createWorkspaceHistory, workspaceView } from './workspaceHistory.ts';

test('competition tab and season survive Back/Forward and legacy entries default to Games', () => {
  const browser = memoryHistory();
  const history = createWorkspaceHistory(browser);
  const list = workspaceView('club', 'competitions');
  history.reset('user', list);
  const detail = { ...list, competitionId: 'league' };
  history.move('user', detail);
  const selected = { ...detail, competitionTab: 'entries', competitionSeasonFilter: 'season' };
  history.move('user', selected, 'replace');
  browser.back();
  assert.deepEqual(history.read('user').view, list);
  browser.forward();
  assert.deepEqual(history.read('user').view, selected);
  const legacy = { ...detail };
  delete legacy.competitionTab;
  delete legacy.competitionSeasonFilter;
  history.reset('user', legacy);
  assert.deepEqual(history.read('user').view, detail);
  history.reset('user', { ...detail, competitionTab: 'invalid' });
  assert.equal(history.read('user'), null);
});

function memoryHistory() {
  let pointer = 0;
  const states = [{ preserved: true }];
  return {
    get state() { return states[pointer]; },
    get pointer() { return pointer; },
    get length() { return states.length; },
    pushState(state) { states.splice(++pointer, states.length, state); },
    replaceState(state) { states[pointer] = state; },
    back() { if (pointer) pointer--; },
    forward() { if (pointer + 1 < states.length) pointer++; },
  };
}

test('Back and Forward restore the list, team and its selected tab without leaving the app', () => {
  const browser = memoryHistory();
  const history = createWorkspaceHistory(browser);
  const root = workspaceView('club');
  const list = workspaceView('club', 'teams');
  const team = { ...list, teamId: 'team' };
  const players = { ...team, teamTab: 'players' };
  history.reset('user', root);
  history.move('user', list);
  history.move('user', team);
  history.move('user', players, 'replace');
  assert.equal(browser.length, 3);
  history.move('user', players);
  assert.equal(browser.length, 3);
  browser.back();
  assert.deepEqual(history.read('user').view, list);
  browser.forward();
  assert.deepEqual(history.read('user').view, players);
  assert.equal(history.backTo('user', list), true);
  assert.equal(browser.pointer, 1);
  browser.back();
  assert.deepEqual(history.read('user').view, root);
  assert.equal(browser.state.preserved, true);
});

test('a player profile and league and opponent details return to their existing parent entries', () => {
  const browser = memoryHistory();
  const history = createWorkspaceHistory(browser);
  const team = { ...workspaceView('club', 'teams'), teamId: 'team', teamTab: 'players' };
  const competition = workspaceView('club', 'competitions');
  const opponents = workspaceView('club', 'opponents');
  history.reset('user', team);
  history.move('user', { ...team, playerId: 'player' });
  browser.back();
  assert.deepEqual(history.read('user').view, team);
  browser.forward();
  assert.equal(history.read('user').view.playerId, 'player');
  history.backTo('user', team);
  history.move('user', competition);
  history.move('user', { ...competition, competitionId: 'league' });
  assert.equal(history.backTo('user', competition), true);
  history.move('user', opponents);
  history.move('user', { ...opponents, opponentId: 'opponent' });
  browser.back();
  assert.deepEqual(history.read('user').view, opponents);
});

test('closing a game returns to its list; previous user history is not restored', () => {
  const browser = memoryHistory();
  const history = createWorkspaceHistory(browser);
  const games = workspaceView('club', 'games');
  history.reset('user', games);
  history.move('user', { ...games, gameId: 'game', gameSection: 'result' });
  history.move('user', { ...games, gameId: 'game', gameSection: 'statistics' }, 'replace');
  assert.equal(history.backTo('user', games), true);
  assert.deepEqual(history.read('user').view, games);
  assert.equal(history.read('different-user'), null);
  assert.equal(history.read('user', null), null);
  assert.equal(history.backTo('user', workspaceView('club')), false);
  assert.equal(browser.pointer, 0);
});

test('legacy opponent history opens the direct club directory and seasons restore independently', () => {
  const browser = memoryHistory();
  const history = createWorkspaceHistory(browser);
  history.reset('user', { ...workspaceView('club', 'games'), opponents: true, opponentId: 'opponent' });
  const expected = { ...workspaceView('club', 'opponents'), opponentId: 'opponent' };
  assert.deepEqual(history.read('user').view, expected);
  const seasons = workspaceView('club', 'seasons');
  history.move('user', seasons);
  assert.deepEqual(history.read('user').view, seasons);
  browser.back();
  assert.deepEqual(history.read('user').view, expected);
});

test('opponent team details and new-team dialogs return to the same club through Back and Forward', () => {
  const browser = memoryHistory();
  const history = createWorkspaceHistory(browser);
  const club = { ...workspaceView('club', 'opponents'), opponentId: 'opponent' };
  history.reset('user', club);
  const team = { ...club, opponentTeamId: 'team' };
  history.move('user', team);
  browser.back();
  assert.deepEqual(history.read('user').view, club);
  browser.forward();
  assert.deepEqual(history.read('user').view, team);
  assert.equal(history.backTo('user', club), true);
  history.move('user', { ...club, opponentTeamId: 'new' });
  assert.equal(history.backTo('user', club), true);
  const legacy = { ...club };
  delete legacy.opponentTeamId;
  history.reset('user', legacy);
  assert.deepEqual(history.read('user').view, club);
});
