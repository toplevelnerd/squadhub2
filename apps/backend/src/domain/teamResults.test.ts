import { describe, expect, it } from 'vitest';
import { aggregateTeamResults, type CompletedGame } from './teamResults.js';

function game(day: number, own: number | null, opponent: number | null,
  options: Partial<CompletedGame> = {}): CompletedGame {
  return { id: String(day), startsAt: '2026-12-' + String(day).padStart(2, '0') + 'T15:00:00Z',
    status: 'completed', homeTeamId: 'own', awayTeamId: 'other',
    homeScore: own, awayScore: opponent, wentOvertime: false, ...options };
}

describe('team statistics', () => {
  it('uses separate denominators, reverses away scores, and keeps draws independent', () => {
    const summary = aggregateTeamResults([
      game(1, 96, 80), game(2, 70, 80), game(3, 77, 77),
      game(4, 60, 84, { homeTeamId: 'other', awayTeamId: 'own' }),
      game(5, null, null), game(6, 100, 0, { status: 'cancelled' }),
    ], 'own');
    expect(summary.scoring).toEqual({
      overall: { played: 4, forPerGame: 81.75, againstPerGame: 74.25 },
      win: { played: 2, forPerGame: 90, againstPerGame: 70 },
      loss: { played: 1, forPerGame: 70, againstPerGame: 80 },
      draw: { played: 1, forPerGame: 77, againstPerGame: 77 },
    });
    expect(summary.recent.map((g) => g.outcome)).toEqual(['win', 'draw', 'loss', 'win']);
    expect(summary.series).toBeUndefined();
    const dashboard = aggregateTeamResults([game(2, 4, 3), game(1, 0, 2)], 'own', 1, true);
    expect(dashboard.series?.map(({ gameId, scored, conceded }) => [gameId, scored, conceded]))
      .toEqual([['1', 0, 2], ['2', 4, 3]]);
  });
  it('measures the current run across the whole chronology, not only the visible form', () => {
    const summary = aggregateTeamResults([
      game(31, 2, 2, { shootout: { homeScore: 1, awayScore: 2 } }),
      game(30, 0, 2), game(29, 1, 1),
      ...[28, 27, 26, 25, 24, 23].map((day) => game(day, 2, 1)),
      game(22, 0, 1), game(21, 1, 0), game(20, 3, 0),
    ], 'own', 1);
    expect(summary.recent.map((g) => g.outcome)).toEqual(['loss']);
    expect(summary.streaks).toEqual({
      current: { outcome: 'loss', length: 2 }, longest: { win: 6, loss: 2, draw: 1 },
    });
    expect(summary.scoring.loss.forPerGame).toBe(2 / 3);
    const onlyWins = aggregateTeamResults([game(1, 2, 0), game(2, 2, 0), game(3, 2, 0)], 'own', 0);
    expect(onlyWins.streaks.current).toEqual({ outcome: 'win', length: 3 });
    expect(onlyWins.scoring.draw.forPerGame).toBeNull();
  });
});
