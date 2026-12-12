export type YearBasis = 'season_start' | 'season_end';

export function validCutoff(month: number, day: number) {
  return month >= 1 && month <= 12 && day >= 1 &&
    day <= new Date(Date.UTC(2001, month, 0)).getUTCDate();
}

export function firstEligibleBirthDate(year: number, month: number, day: number, underAge: number) {
  // On the cutoff a player born exactly N years earlier has already reached N.
  const next = new Date(Date.UTC(year - underAge, month - 1, day + 1));
  return next.toISOString().slice(0, 10);
}

export function underAgeFromCode(code: string) {
  const match = /^(?:[MWFX])?U[-_ ]?([1-9][0-9]?)$/i.exec(code);
  return match ? Number(match[1]) : null;
}

export interface SeasonAgeClass {
  federationId: string;
  code: string;
  label: string;
  minAge: number | null;
  maxAge: number | null;
  ageOverride: number | null;
  fullVersion: boolean;
  year: number;
  month: number;
  day: number;
}

export function playerAgeClass(birth: string | null, classes: SeasonAgeClass[]): string | null {
  if (!birth) return null;
  const matches = new Map<string, { limit: number; minimum: number; labels: Set<string> }>();
  for (const rule of classes) {
    const { year, month, day, minAge } = rule;
    const under = underAgeFromCode(rule.code);
    const max = rule.fullVersion ? rule.maxAge : rule.ageOverride ?? under ?? rule.maxAge;
    if (minAge === null && max === null) continue;
    if (birth >= firstEligibleBirthDate(year, month, day, minAge ?? 0)) continue;
    if (max !== null && birth < firstEligibleBirthDate(year, month, day, max)) continue;

    // The closest upper bound identifies the natural class even when a player may play up.
    const limit = max ?? Infinity;
    const minimum = minAge ?? 0;
    const labelAge = underAgeFromCode(rule.label);
    const label = labelAge !== null ? 'U' + labelAge :
      max === null && minAge !== null && /^(men|women|herren|damen)$/i.test(rule.label) ? minAge + '+' : rule.label;
    const match = matches.get(rule.federationId);
    if (!match || limit < match.limit || (limit === match.limit && minimum > match.minimum)) {
      matches.set(rule.federationId, { limit, minimum, labels: new Set([label]) });
    } else if (limit === match.limit && minimum === match.minimum) {
      match.labels.add(label);
    }
  }
  const labels = new Set([...matches.values()].flatMap(match => [...match.labels]));
  return labels.size === 1 ? [...labels][0] : null;
}
