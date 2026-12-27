export interface EstimateRepairCostInput {
  parts_cost: number;
  labor_cost: number;
}

export interface EstimateRepairCostResult {
  parts_cost: number;
  labor_cost: number;
  total_repair_cost: number;
}

export function estimateRepairCost(
  input: EstimateRepairCostInput
): EstimateRepairCostResult {
  const { parts_cost, labor_cost } = input;
  const total_repair_cost = Number((parts_cost + labor_cost).toFixed(2));

  return {
    parts_cost,
    labor_cost,
    total_repair_cost,
  };
}
