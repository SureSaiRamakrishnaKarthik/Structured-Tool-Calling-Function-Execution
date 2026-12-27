export interface CalculateDowntimeInput {
  hours: number;
  cost_per_hour: number;
}

export interface CalculateDowntimeResult {
  downtime_hours: number;
  cost_per_hour: number;
  total_loss: number;
}

export function calculateDowntime(
  input: CalculateDowntimeInput
): CalculateDowntimeResult {
  const { hours, cost_per_hour } = input;
  const total_loss = Number((hours * cost_per_hour).toFixed(2));

  return {
    downtime_hours: hours,
    cost_per_hour,
    total_loss,
  };
}
