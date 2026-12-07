export type SportCode = 'basketball' | 'soccer' | 'hockey' | 'volleyball' | 'handball';

export interface PeriodScore {
  number: number;
  kind: 'regular' | 'overtime' | 'set';
  homeScore: number;
  awayScore: number;
}

export interface GameScore {
  status: 'scheduled' | 'in_progress' | 'completed' | 'cancelled';
  homeScore: number | null;
  awayScore: number | null;
  wentOvertime: boolean;
  periods: PeriodScore[];
}

const regularPeriods: Record<Exclude<SportCode, 'volleyball'>, number> = {
  basketball: 4, soccer: 2, hockey: 3, handball: 2,
};

export class GameScoreError extends Error {
  constructor(message: string) { super(message); }
}

/** Scores are centralized here; adapters never duplicate sport rules. */
export function validateGameScore(sport: string, score: GameScore): void {
  if (!['basketball', 'soccer', 'hockey', 'volleyball', 'handball'].includes(sport)) {
    throw new GameScoreError('Unsupported sport');
  }
  const completed = score.status === 'completed';
  const hasHome = score.homeScore !== null;
  const hasAway = score.awayScore !== null;
  if (hasHome !== hasAway || (completed && !hasHome)) {
    throw new GameScoreError('Both total scores are required for completed games');
  }
  if ([score.homeScore, score.awayScore].some((n) =>
    n !== null && (!Number.isSafeInteger(n) || n < 0))) {
    throw new GameScoreError('Scores must be non-negative integers');
  }
  if (score.status === 'cancelled' && (hasHome || score.periods.length)) {
    throw new GameScoreError('Cancelled games cannot have results');
  }
  if (score.status === 'scheduled' && (hasHome || score.periods.length)) {
    throw new GameScoreError('Scheduled games cannot have results');
  }
  for (const [index, period] of score.periods.entries()) {
    if (period.number !== index + 1 ||
      !Number.isSafeInteger(period.homeScore) || period.homeScore < 0 ||
      !Number.isSafeInteger(period.awayScore) || period.awayScore < 0) {
      throw new GameScoreError('Periods must be sequential and have valid scores');
    }
  }
  if (sport === 'volleyball') {
    if (score.wentOvertime || score.periods.some((p) => p.kind !== 'set')) {
      throw new GameScoreError('Volleyball uses sets, not overtime periods');
    }
    if (score.periods.length) {
      if (score.periods.length > 5 || (completed && score.periods.length < 3)) {
        throw new GameScoreError('Volleyball results require three to five sets');
      }
      if (score.periods.some((p) => p.homeScore === p.awayScore)) {
        throw new GameScoreError('A volleyball set cannot end level');
      }
      const home = score.periods.filter((p) => p.homeScore > p.awayScore).length;
      const away = score.periods.length - home;
      if (score.homeScore !== home || score.awayScore !== away) {
        throw new GameScoreError('Volleyball match scores must equal sets won');
      }
      if (completed && (Math.max(home, away) !== 3 ||
        score.periods.some((_, idx) => idx < score.periods.length - 1 &&
          Math.max(
            score.periods.slice(0, idx + 1).filter((p) => p.homeScore > p.awayScore).length,
            score.periods.slice(0, idx + 1).filter((p) => p.awayScore > p.homeScore).length,
          ) === 3))) {
        throw new GameScoreError('Volleyball must stop when a team wins three sets');
      }
    } else if (completed && Math.max(score.homeScore!, score.awayScore!) !== 3) {
      throw new GameScoreError('Volleyball result must have three winning sets');
    }
    return;
  }

  const expected = regularPeriods[sport as Exclude<SportCode, 'volleyball'>];
  const main = score.periods.filter((p) => p.kind === 'regular');
  const extras = score.periods.filter((p) => p.kind === 'overtime');
  if (score.periods.some((p) => p.kind === 'set') ||
    score.periods.some((p, i) => i >= expected && p.kind === 'regular') ||
    score.periods.some((p, i) => i < expected && p.kind !== 'regular')) {
    throw new GameScoreError('Period types do not match the selected sport');
  }
  if (completed && score.periods.length && main.length !== expected) {
    throw new GameScoreError('Missing regular periods');
  }
  if (extras.length > 0 !== score.wentOvertime && score.periods.length) {
    throw new GameScoreError('Overtime flag does not match period breakdown');
  }
  if (score.periods.length) {
    const home = score.periods.reduce((sum, p) => sum + p.homeScore, 0);
    const away = score.periods.reduce((sum, p) => sum + p.awayScore, 0);
    if (home !== score.homeScore || away !== score.awayScore) {
      throw new GameScoreError('Period totals do not match the final score');
    }
  }
  if (completed && sport === 'basketball' && score.homeScore === score.awayScore) {
    throw new GameScoreError('Completed basketball games cannot end in a draw');
  }
}
