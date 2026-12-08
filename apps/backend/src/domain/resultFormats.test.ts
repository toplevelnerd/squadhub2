import { describe, expect, it } from 'vitest';
import { defaultResultFormat, validateGameScore, type GameScore } from './scoreRules.js';
import { aggregateTeamResults } from './teamResults.js';

const complete = (homeScore: number, awayScore: number,
  periods: GameScore['periods'] = [], extra: Partial<GameScore> = {}): GameScore =>
  ({ status: 'completed', homeScore, awayScore, wentOvertime: false, periods, ...extra });

describe('team result formats', () => {
  it('distinguishes halves, thirds, quarters and won sets', () => {
    expect(defaultResultFormat('soccer')).toEqual({ mode: 'sum', unit: 'half', regularCount: 2 });
    expect(defaultResultFormat('hockey')).toEqual({ mode: 'sum', unit: 'third', regularCount: 3 });
    expect(defaultResultFormat('basketball')).toEqual({ mode: 'sum', unit: 'quarter', regularCount: 4 });
    expect(defaultResultFormat('volleyball')).toEqual({ mode: 'sets_won', setsToWin: 3 });
  });
  it('accepts a timed variant without reinterpreting legacy defaults', () => {
    const halves: GameScore['periods'] = [
      { number: 1, kind: 'regular', homeScore: 38, awayScore: 40 },
      { number: 2, kind: 'regular', homeScore: 51, awayScore: 44 },
    ];
    expect(() => validateGameScore('basketball', complete(89, 84, halves))).toThrow('Missing regular');
    expect(() => validateGameScore('basketball', complete(89, 84, halves, {
      resultFormat: { mode: 'sum', unit: 'half', regularCount: 2 },
    }))).not.toThrow();
  });
  it('counts won sets rather than points, including a shorter set format', () => {
    const sets: GameScore['periods'] = [
      { number: 1, kind: 'set', homeScore: 25, awayScore: 22 },
      { number: 2, kind: 'set', homeScore: 10, awayScore: 25 },
      { number: 3, kind: 'set', homeScore: 15, awayScore: 13 },
    ];
    const resultFormat = { mode: 'sets_won', setsToWin: 2 } as const;
    expect(() => validateGameScore('volleyball', complete(2, 1, sets, { resultFormat }))).not.toThrow();
    expect(() => validateGameScore('volleyball', complete(50, 60, sets, { resultFormat }))).toThrow('sets won');
    expect(() => validateGameScore('volleyball', complete(2, 2, [], { resultFormat }))).toThrow('target');
  });
  it('keeps a shootout out of the match tally but records the match winner', () => {
    const halves: GameScore['periods'] = [
      { number: 1, kind: 'regular', homeScore: 1, awayScore: 0 },
      { number: 2, kind: 'regular', homeScore: 0, awayScore: 1 },
    ];
    const shootout = { homeScore: 5, awayScore: 4 };
    expect(() => validateGameScore('soccer', complete(1, 1, halves, { shootout }))).not.toThrow();
    expect(() => validateGameScore('soccer', complete(6, 5, halves, { shootout }))).toThrow('Shootout');
    expect(() => validateGameScore('soccer', complete(1, 1, halves, {
      shootout: { homeScore: 5, awayScore: 5 },
    }))).toThrow('Shootout');
    const game = { id: 'game', startsAt: '2026-12-01T12:00:00Z', status: 'completed' as const,
      homeTeamId: 'home', awayTeamId: 'away', homeScore: 1, awayScore: 1, wentOvertime: false, shootout };
    expect(aggregateTeamResults([game], 'home').overall).toMatchObject({
      wins: 1, draws: 0, scored: 1, conceded: 1,
    });
    expect(aggregateTeamResults([game], 'away').recent[0].shootout).toEqual({ scored: 4, conceded: 5 });
  });
});
