export type SportCode = 'basketball' | 'soccer' | 'hockey' | 'volleyball' | 'handball';

export interface PeriodScore {
  number: number;
  kind: 'regular' | 'overtime' | 'set';
  homeScore: number;
  awayScore: number;
}

export type ResultFormat =
  | { mode: 'sum'; unit: 'half' | 'third' | 'quarter' | 'period'; regularCount: number }
  | { mode: 'sets_won'; setsToWin: number };

export interface ShootoutScore { homeScore: number; awayScore: number }

export interface ResultRuling {
  kind: 'forfeit' | 'awarded' | 'void' | 'other';
  winner?: 'home' | 'away' | 'draw';
  officialScore?: { homeScore: number; awayScore: number };
}

export interface GameScore {
  status: 'scheduled' | 'in_progress' | 'completed' | 'cancelled';
  homeScore: number | null;
  awayScore: number | null;
  wentOvertime: boolean;
  periods: PeriodScore[];
  resultFormat?: ResultFormat | null;
  shootout?: ShootoutScore | null;
  ruling?: ResultRuling | null;
}

const defaults: Record<SportCode, ResultFormat> = {
  basketball: { mode: 'sum', unit: 'quarter', regularCount: 4 },
  soccer: { mode: 'sum', unit: 'half', regularCount: 2 },
  hockey: { mode: 'sum', unit: 'third', regularCount: 3 },
  handball: { mode: 'sum', unit: 'half', regularCount: 2 },
  volleyball: { mode: 'sets_won', setsToWin: 3 },
};
export function defaultResultFormat(sport: string): ResultFormat | null {
  return Object.hasOwn(defaults, sport) ? defaults[sport as SportCode] : null;
}

export class GameScoreError extends Error {
  constructor(message: string) { super(message); }
}

/** Scores are centralized here; adapters never duplicate sport rules. */
export function validateGameScore(sport: string, score: GameScore): void {
  const nativeFormat = defaultResultFormat(sport);
  const format = score.resultFormat ?? nativeFormat;
  if (!format) throw new GameScoreError('A result format is required for this sport');
  if (nativeFormat && nativeFormat.mode !== format.mode) {
    throw new GameScoreError('Result format does not match the selected sport');
  }
  const count = format.mode === 'sum' ? format.regularCount : format.setsToWin;
  if (!Number.isInteger(count) || count < 1 || count > (format.mode === 'sum' ? 50 : 12)) {
    throw new GameScoreError('Invalid result format');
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
  if (score.shootout) {
    const { homeScore, awayScore } = score.shootout;
    if (!completed || !['soccer', 'hockey'].includes(sport) || score.homeScore !== score.awayScore ||
        homeScore === awayScore || [homeScore, awayScore].some((n) => !Number.isSafeInteger(n) || n < 0)) {
      throw new GameScoreError('Shootout requires a completed tied game and a separate deciding score');
    }
  }
  for (const [index, period] of score.periods.entries()) {
    if (period.number !== index + 1 ||
      !Number.isSafeInteger(period.homeScore) || period.homeScore < 0 ||
      !Number.isSafeInteger(period.awayScore) || period.awayScore < 0) {
      throw new GameScoreError('Periods must be sequential and have valid scores');
    }
  }
  if (format.mode === 'sets_won') {
    const target = format.setsToWin;
    if (score.wentOvertime || score.periods.some((p) => p.kind !== 'set')) {
      throw new GameScoreError('Set formats do not use overtime periods');
    }
    if (score.periods.length) {
      if (score.periods.length > target * 2 - 1 || (completed && score.periods.length < target)) {
        throw new GameScoreError('Set count does not match the result format');
      }
      if (score.periods.some((p) => p.homeScore === p.awayScore)) {
        throw new GameScoreError('A recorded set cannot end level');
      }
      const home = score.periods.filter((p) => p.homeScore > p.awayScore).length;
      const away = score.periods.length - home;
      if (score.homeScore !== home || score.awayScore !== away) {
        throw new GameScoreError('Match scores must equal sets won');
      }
      if (completed && (Math.max(home, away) !== target ||
        score.periods.some((_, idx) => idx < score.periods.length - 1 &&
          Math.max(
            score.periods.slice(0, idx + 1).filter((p) => p.homeScore > p.awayScore).length,
            score.periods.slice(0, idx + 1).filter((p) => p.awayScore > p.homeScore).length,
          ) === target))) {
        throw new GameScoreError('Game must stop when a team reaches the target number of sets');
      }
    } else if (completed && (Math.max(score.homeScore!, score.awayScore!) !== target ||
      Math.min(score.homeScore!, score.awayScore!) >= target)) {
      throw new GameScoreError('A completed game must reach the target number of sets');
    }
    return;
  }

  const expected = format.regularCount;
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
