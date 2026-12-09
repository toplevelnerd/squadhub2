import type { Season } from './gamesApi.js';

type SeasonDates = Pick<Season, 'id' | 'startsOn' | 'endsOn' | 'timezone'>;

function dayInZone(now: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(now);
    const get = (part: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === part)?.value;
    return `${get('year')}-${get('month')}-${get('day')}`;
  } catch (cause) {
    if (!(cause instanceof RangeError)) throw cause;
    return now.toISOString().slice(0, 10);
  }
}

export function pickCompetitionSeason(seasons: readonly SeasonDates[], now = new Date()): string {
  const ordered = [...seasons].sort((a, b) => b.startsOn.localeCompare(a.startsOn));
  const dated = ordered.map((season) => ({ season, today: dayInZone(now, season.timezone) }));
  const active = dated.find(({ season, today }) => season.startsOn <= today && today < season.endsOn);
  const latestPast = dated.find(({ season, today }) => season.endsOn <= today);
  return (active?.season ?? latestPast?.season ?? ordered.at(-1))?.id ?? '';
}
