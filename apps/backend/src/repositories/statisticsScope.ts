import type { StatisticsScope } from '../statisticsQuery.js';

export const STATISTICS_COMPETITION_JOINS =
  ' JOIN competitions c ON c.id=cs.competition_id LEFT JOIN competition_phases cp ON cp.id=g.competition_phase_id';

export function statisticsConditions(scope: StatisticsScope, args: unknown[]) {
  const kind = scope.matchScope === 'friendly' ? "c.kind = 'friendly'" : "c.kind <> 'friendly'";
  const conditions = [kind];
  if (scope.competitionSeasonId) conditions.push('cs.id = $' + args.push(scope.competitionSeasonId));
  if (scope.phaseId) conditions.push('cp.id = $' + args.push(scope.phaseId));
  if (scope.phaseKind) conditions.push('cp.kind = $' + args.push(scope.phaseKind));
  return conditions.join(' AND ');
}
