import { z } from 'zod';

export const phaseKind = z.enum(['regular', 'intermediate', 'playoff', 'playout', 'other']);

export const statisticsQueryFields = {
  matchScope: z.enum(['official', 'friendly']).optional(),
  competitionSeasonId: z.uuid().optional(),
  phaseId: z.uuid().optional(),
  phaseKind: phaseKind.optional(),
};

export const statisticsQuery = z.strictObject(statisticsQueryFields);
export type StatisticsScope = z.infer<typeof statisticsQuery>;

export const competitionPhaseInput = z.strictObject({
  name: z.string().trim().min(1).max(100),
  kind: phaseKind,
});
export type CompetitionPhaseInput = z.infer<typeof competitionPhaseInput>;
