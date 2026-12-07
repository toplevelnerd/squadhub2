export interface CompletedGame {
  id: string;
  startsAt: string;
  status: 'scheduled' | 'in_progress' | 'completed' | 'cancelled';
  homeTeamId: string | null;
  awayTeamId: string | null;
  homeScore: number | null;
  awayScore: number | null;
  wentOvertime: boolean;
}

export interface ResultTotals {
  played: number;
  wins: number;
  losses: number;
  draws: number;
  scored: number;
  conceded: number;
  overtimeGames: number;
}

function empty(): ResultTotals {
  return { played: 0, wins: 0, losses: 0, draws: 0, scored: 0, conceded: 0, overtimeGames: 0 };
}

export function aggregateTeamResults(
  games: CompletedGame[], teamId: string, recentCount = 5,
) {
  const overall = empty();
  const home = empty();
  const away = empty();
  const relevant = games.filter((g) =>
    g.status === 'completed' &&
    g.homeScore !== null && g.awayScore !== null &&
    (g.homeTeamId === teamId || g.awayTeamId === teamId));
  relevant.sort((a, b) =>
    b.startsAt.localeCompare(a.startsAt) || b.id.localeCompare(a.id));
  for (const game of relevant) {
    const hosted = game.homeTeamId === teamId;
    const scored = hosted ? game.homeScore! : game.awayScore!;
    const conceded = hosted ? game.awayScore! : game.homeScore!;
    for (const totals of [overall, hosted ? home : away]) {
      totals.played += 1;
      totals.scored += scored;
      totals.conceded += conceded;
      if (scored > conceded) totals.wins += 1;
      else if (scored < conceded) totals.losses += 1;
      else totals.draws += 1;
      if (game.wentOvertime) totals.overtimeGames += 1;
    }
  }
  return {
    overall, home, away,
    recent: relevant.slice(0, Math.max(0, Math.min(recentCount, 25)))
      .map((game) => ({
        gameId: game.id,
        startsAt: game.startsAt,
        isHome: game.homeTeamId === teamId,
        scored: game.homeTeamId === teamId ? game.homeScore : game.awayScore,
        conceded: game.homeTeamId === teamId ? game.awayScore : game.homeScore,
        wentOvertime: game.wentOvertime,
      })),
  };
}
