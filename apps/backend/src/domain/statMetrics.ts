export type StatScope = 'player' | 'team';
export type StatUnit = 'count' | 'minutes' | 'percent' | 'number';
export interface StatMetric {
  code: string; label: string; scope: StatScope; unit: StatUnit; enabled: boolean;
}
function metric(code: string, label: string, unit: StatUnit = 'count', scope: StatScope = 'player'): StatMetric {
  return { code, label, scope, unit, enabled: true };
}
const minutes = metric('minutes', 'Minutes played', 'minutes');
const presets: Record<string, StatMetric[]> = {
  basketball: [metric('points', 'Points'), metric('rebounds', 'Rebounds'), metric('assists', 'Assists'),
    metric('turnovers', 'Turnovers'), minutes, metric('fouls', 'Fouls')],
  football: [minutes, metric('goals', 'Goals'), metric('assists', 'Assists'),
    metric('completed_passes', 'Completed passes'), metric('fouls', 'Fouls'),
    metric('yellow_cards', 'Yellow cards'), metric('red_cards', 'Red cards'),
    metric('shots', 'Shots', 'count', 'team'), metric('possession', 'Possession', 'percent', 'team')],
  ice_hockey: [minutes, metric('goals', 'Goals'), metric('assists', 'Assists'),
    metric('penalty_minutes', 'Penalty minutes', 'minutes'), metric('shots_on_goal', 'Shots on goal', 'count', 'team')],
  volleyball: [metric('attack_points', 'Attack points'), metric('aces', 'Aces'),
    metric('blocks', 'Blocks'), metric('digs', 'Digs'), metric('service_errors', 'Service errors')],
};
export function effectiveMetrics(sportCode: string, settings: StatMetric[]) {
  const code = sportCode.toLowerCase().replace(/-/g, '_');
  const defaults = presets[code] ?? (code === 'icehockey' || code === 'hockey' ? presets.ice_hockey : [minutes]);
  const values = new Map(defaults.map((item) => [item.code, item]));
  for (const item of settings) values.set(item.code, item);
  return [...values.values()];
}
export function validStatValue(unit: StatUnit, value: number) {
  return Number.isFinite(value) && value >= 0 && value <= 999999999
    && (unit !== 'count' || Number.isInteger(value))
    && (unit !== 'percent' || value <= 100);
}
