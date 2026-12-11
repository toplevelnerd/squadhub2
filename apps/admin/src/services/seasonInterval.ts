import type { Season } from './gamesApi.js';

function dayInSeasonZone(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const part = (name: string) => parts.find((item) => item.type === name)?.value;
  return [part('year'), part('month'), part('day')].join('-');
}
export function isCurrentSeason(season: Pick<Season, 'startsOn' | 'endsOn' | 'timezone'>, now: Date) {
  try {
    const today = dayInSeasonZone(now, season.timezone);
    return season.startsOn <= today && today < season.endsOn;
  } catch {
    return false;
  }
}
