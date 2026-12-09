import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { pickCompetitionSeason } from './competitionSeason.ts';

const season = (id, startsOn, endsOn) => ({ id, startsOn, endsOn, timezone: 'Europe/Vienna' });
const current = season('current', '2026-09-01', '2027-07-01');
const future = season('future', '2027-09-01', '2028-07-01');
const past = season('past', '2025-09-01', '2026-07-01');

test('current season beats a newer but future season', () => {
  assert.equal(pickCompetitionSeason([future, current, past], new Date('2026-12-09T06:00:00Z')), 'current');
});

test('season start is inclusive and season end is exclusive in local time', () => {
  const end = new Date('2027-06-30T22:00:00Z');
  assert.equal(pickCompetitionSeason([current, future], end), 'current'); // latest past
  assert.equal(pickCompetitionSeason([future, past], new Date('2027-08-31T22:00:00Z')), 'future');
  const overlaps = season('overlap', '2026-09-02', '2027-07-01');
  assert.equal(pickCompetitionSeason([overlaps, current], new Date('2026-09-01T22:00:00Z')), 'overlap');
  const earlierButStillActive = season('still-active', '2026-08-01', '2027-08-01');
  assert.equal(pickCompetitionSeason([current, earlierButStillActive], end), 'still-active');
});

test('fall back to most recent past or nearest future', () => {
  const now = new Date('2026-07-15T12:00:00Z');
  assert.equal(pickCompetitionSeason([future, current, past], now), 'past');
  assert.equal(pickCompetitionSeason([future, current], now), 'current');
  assert.equal(pickCompetitionSeason([], now), '');
});
