export const competitionPhaseKinds = ['regular', 'intermediate', 'playoff', 'playout', 'other'] as const;
export type PhaseKind = (typeof competitionPhaseKinds)[number];
export type CompetitionPhaseTarget = 'competition' | 'edition';

export interface CompetitionPhase {
  id: string;
  name: string;
  kind: PhaseKind;
}

export interface StatisticsScope {
  matchScope?: 'official' | 'friendly';
  competitionSeasonId?: string;
  phaseId?: string;
  phaseKind?: PhaseKind;
}

export function statisticsParams(scope: StatisticsScope, seasonId?: string) {
  const query = new URLSearchParams();
  if (seasonId) query.set('seasonId', seasonId);
  if (scope.matchScope) query.set('matchScope', scope.matchScope);
  if (scope.competitionSeasonId) query.set('competitionSeasonId', scope.competitionSeasonId);
  if (scope.phaseId) query.set('phaseId', scope.phaseId);
  if (scope.phaseKind) query.set('phaseKind', scope.phaseKind);
  return query;
}
