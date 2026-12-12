export interface AgeGroupUsage { teams: number; opponentTeams: number; federationRules: number; total: number }
export class AgeGroupRuleError extends Error {
  constructor(readonly code: 'AGE_GROUP_SEASON_REQUIRED' | 'AGE_GROUP_CODE_IMMUTABLE' | 'AGE_GROUP_CODE_EXISTS' | 'AGE_GROUP_IN_USE', readonly usage?: AgeGroupUsage) {
    super(code);
  }
}
