import { describe, it, expect } from 'vitest';
import { validateGameScore, GameScoreError, type GameScore } from './scoreRules.js';
import { aggregateTeamResults, type CompletedGame } from './teamResults.js';

const basketball: GameScore = {
  status: 'completed', homeScore: 93, awayScore: 84, wentOvertime: false,
  periods: [
    { number: 1, kind: 'regular', homeScore: 20, awayScore: 19 },
    { number: 2, kind: 'regular', homeScore: 26, awayScore: 22 },
    { number: 3, kind: 'regular', homeScore: 23, awayScore: 20 },
    { number: 4, kind: 'regular', homeScore: 24, awayScore: 23 },
  ],
};

describe('sport score validation', () => {
  it('accepts a complete basketball box score, rejects mismatched totals and draws', () => {
    expect(() => validateGameScore('basketball', basketball)).not.toThrow();
    expect(() => validateGameScore('basketball', { ...basketball, homeScore: 90 }))
      .toThrow(GameScoreError);
    expect(() => validateGameScore('basketball', { ...basketball, homeScore: 84, awayScore: 84, periods: [] }))
      .toThrow('draw');
  });
  it('accepts soccer halves and a draw', () => {
    expect(() => validateGameScore('soccer', {
      status: 'completed', homeScore: 1, awayScore: 1, wentOvertime: false,
      periods: [
        { number: 1, kind: 'regular', homeScore: 1, awayScore: 0 },
        { number: 2, kind: 'regular', homeScore: 0, awayScore: 1 },
      ],
    })).not.toThrow();
  });
  it('requires match scores to equal won volleyball sets', () => {
    const periods = [25, 25, 25].map((score, i) => ({
      number: i + 1, kind: 'set' as const, homeScore: score, awayScore: 17,
    }));
    expect(() => validateGameScore('volleyball', {
      status: 'completed', homeScore: 3, awayScore: 0, wentOvertime: false, periods,
    })).not.toThrow();
    expect(() => validateGameScore('volleyball', {
      status: 'completed', homeScore: 75, awayScore: 51, wentOvertime: false, periods,
    })).toThrow('sets won');
  });
  it('rejects period types incompatible with sport and cancelled scores', () => {
    expect(() => validateGameScore('hockey', { ...basketball })).toThrow();
    expect(() => validateGameScore('basketball', { ...basketball, status: 'cancelled' }))
      .toThrow('Cancelled');
  });
});

describe('team result aggregation', () => {
  const games: CompletedGame[] = [
    { id: '1', startsAt: '2026-10-02T15:00:00Z', status: 'completed', homeTeamId: 'a',
      awayTeamId: 'b', homeScore: 80, awayScore: 70, wentOvertime: false },
    { id: '2', startsAt: '2026-10-08T15:00:00Z', status: 'completed', homeTeamId: 'b',
      awayTeamId: 'a', homeScore: 70, awayScore: 70, wentOvertime: true },
    { id: '3', startsAt: '2026-10-11T15:00:00Z', status: 'scheduled', homeTeamId: 'a',
      awayTeamId: 'c', homeScore: null, awayScore: null, wentOvertime: false },
  ];
  it('counts only completed games and splits home/away', () => {
    const stats = aggregateTeamResults(games, 'a');
    expect(stats.overall).toEqual({ played: 2, wins: 1, losses: 0, draws: 1,
      scored: 150, conceded: 140, overtimeGames: 1 });
    expect(stats.home.played).toBe(1);
    expect(stats.away.draws).toBe(1);
    expect(stats.recent.map((g) => g.gameId)).toEqual(['2', '1']);
  });
});
