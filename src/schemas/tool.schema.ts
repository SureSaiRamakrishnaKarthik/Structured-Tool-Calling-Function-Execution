import { z } from "zod";

export const MAX_REPORT_LENGTH = 5000;

// --- Tool Argument Schemas (strict: rejects unknown keys, null, strings, NaN/Infinity) ---

export const calculateDowntimeInputSchema = z
  .object({
    hours: z
      .number()
      .finite("hours must be a finite number.")
      .positive("hours must be a positive number."),
    cost_per_hour: z
      .number()
      .finite("cost_per_hour must be a finite number.")
      .nonnegative("cost_per_hour must be a non-negative number."),
  })
  .strict();

export const estimateRepairCostInputSchema = z
  .object({
    parts_cost: z
      .number()
      .finite("parts_cost must be a finite number.")
      .nonnegative("parts_cost must be a non-negative number."),
    labor_cost: z
      .number()
      .finite("labor_cost must be a finite number.")
      .nonnegative("labor_cost must be a non-negative number."),
  })
  .strict();

export const generateSummaryInputSchema = z
  .object({
    report_text: z
      .string()
      .trim()
      .min(1, "report_text must be a non-empty string.")
      .max(
        MAX_REPORT_LENGTH,
        `report_text must not exceed ${MAX_REPORT_LENGTH} characters.`
      ),
  })
  .strict();

// --- Tool Output Schemas ---

export const calculateDowntimeResultSchema = z
  .object({
    downtime_hours: z.number().finite().positive(),
    cost_per_hour: z.number().finite().nonnegative(),
    total_loss: z.number().finite().nonnegative(),
  })
  .strict();

export const estimateRepairCostResultSchema = z
  .object({
    parts_cost: z.number().finite().nonnegative(),
    labor_cost: z.number().finite().nonnegative(),
    total_repair_cost: z.number().finite().nonnegative(),
  })
  .strict();

export const generateSummaryResultSchema = z
  .object({
    summary: z.string().min(1),
  })
  .strict();

// --- Allowed Tool Name Enum ---

export const toolNameSchema = z.enum([
  "calculate_downtime",
  "estimate_repair_cost",
  "generate_summary",
]);

export type ToolName = z.infer<typeof toolNameSchema>;
export type CalculateDowntimeInput = z.infer<typeof calculateDowntimeInputSchema>;
export type EstimateRepairCostInput = z.infer<typeof estimateRepairCostInputSchema>;
export type GenerateSummaryInput = z.infer<typeof generateSummaryInputSchema>;
