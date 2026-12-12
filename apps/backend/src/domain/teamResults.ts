export interface CompletedGame {
  opponent?: string;
  id: string;
  startsAt: string;
  status: 'scheduled' | 'in_progress' | 'completed' | 'cancelled';
  homeTeamId: string | null;
  awayTeamId: string | null;
  homeScore: number | null;
  awayScore: number | null;
  wentOvertime: boolean;
  shootout?: { homeScore: number; awayScore: number } | null;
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

export type MatchOutcome = 'win' | 'loss' | 'draw';
interface TeamResultGame {
  opponent?: string;
  gameId: string; startsAt: string; isHome: boolean; scored: number; conceded: number;
  wentOvertime: boolean; outcome: MatchOutcome;
  shootout?: { scored: number; conceded: number };
}
interface OutcomeTotals { played: number; scored: number; conceded: number }

function empty(): ResultTotals {
  return { played: 0, wins: 0, losses: 0, draws: 0, scored: 0, conceded: 0, overtimeGames: 0 };
}
function emptyOutcome(): OutcomeTotals {
  return { played: 0, scored: 0, conceded: 0 };
}
function perGame(totals: OutcomeTotals) {
  return {
    played: totals.played,
    forPerGame: totals.played ? totals.scored / totals.played : null,
    againstPerGame: totals.played ? totals.conceded / totals.played : null,
  };
}

export function aggregateTeamResults(games: CompletedGame[], teamId: string, recentCount = 5, includeSeries = false) {
  const overall = empty();
  const home = empty();
  const away = empty();
  const outcomes = { win: emptyOutcome(), loss: emptyOutcome(), draw: emptyOutcome() };
  const longest = { win: 0, loss: 0, draw: 0 };
  let current: { outcome: MatchOutcome; length: number } | null = null;
  let previousOutcome: MatchOutcome | null = null;
  let length = 0;
  let stillCurrent = true;
  const recent: TeamResultGame[] = [];
  const series: TeamResultGame[] = [];
  const limit = Math.max(0, Math.min(recentCount, 25));
  const relevant = games.filter((g) =>
    g.status === 'completed' &&
    g.homeScore !== null && g.awayScore !== null &&
    (g.homeTeamId === teamId || g.awayTeamId === teamId));
  relevant.sort((a, b) =>
    b.startsAt.localeCompare(a.startsAt) || b.id.localeCompare(a.id));
  for (const game of relevant) {
    const isHome = game.homeTeamId === teamId;
    const scored = isHome ? game.homeScore! : game.awayScore!;
    const conceded = isHome ? game.awayScore! : game.homeScore!;
    const shootout = game.shootout ? {
      scored: isHome ? game.shootout.homeScore : game.shootout.awayScore,
      conceded: isHome ? game.shootout.awayScore : game.shootout.homeScore,
    } : null;
    const difference = scored - conceded || (shootout ? shootout.scored - shootout.conceded : 0);
    const outcome: MatchOutcome = difference > 0 ? 'win' : difference < 0 ? 'loss' : 'draw';
    for (const totals of [overall, isHome ? home : away]) {
      totals.played++;
      totals.scored += scored;
      totals.conceded += conceded;
      if (outcome === 'win') totals.wins++;
      else if (outcome === 'loss') totals.losses++;
      else totals.draws++;
      if (game.wentOvertime) totals.overtimeGames++;
    }
    const group = outcomes[outcome];
    group.played++;
    group.scored += scored;
    group.conceded += conceded;

    length = outcome === previousOutcome ? length + 1 : 1;
    previousOutcome = outcome;
    longest[outcome] = Math.max(longest[outcome], length);
    if (current && current.outcome !== outcome) stillCurrent = false;
    if (stillCurrent) current = { outcome, length };
    const entry = {
      gameId: game.id, startsAt: game.startsAt, isHome, scored, conceded,
      wentOvertime: game.wentOvertime, outcome, ...(shootout ? { shootout } : {}),
    };
    if (recent.length < limit) recent.push(entry);
    if (includeSeries) series.push(game.opponent ? { ...entry, opponent: game.opponent } : entry);
  }
  return {
    overall, home, away,
    scoring: { overall: perGame(overall), win: perGame(outcomes.win),
      loss: perGame(outcomes.loss), draw: perGame(outcomes.draw) },
    streaks: { current, longest },
    recent, ...(includeSeries ? { series: series.reverse() } : {}),
  };
}
