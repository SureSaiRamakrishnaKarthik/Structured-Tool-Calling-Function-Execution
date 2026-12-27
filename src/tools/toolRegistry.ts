import type { ChatCompletionTool } from "openai/resources/chat/completions";
import type { ZodTypeAny } from "zod";
import {
  calculateDowntimeInputSchema,
  calculateDowntimeResultSchema,
  estimateRepairCostInputSchema,
  estimateRepairCostResultSchema,
  generateSummaryInputSchema,
  generateSummaryResultSchema,
  toolNameSchema,
  type ToolName,
} from "../schemas/tool.schema";
import { calculateDowntime } from "./calculateDowntime";
import { estimateRepairCost } from "./estimateRepairCost";
import { generateSummary } from "./generateSummary";

export interface RegisteredTool {
  name: ToolName;
  definition: ChatCompletionTool;
  inputSchema: ZodTypeAny;
  outputSchema: ZodTypeAny;
  execute: (args: unknown) => Record<string, unknown>;
}

const toolEntries: RegisteredTool[] = [
  {
    name: "calculate_downtime",
    definition: {
      type: "function",
      function: {
        name: "calculate_downtime",
        description:
          "Calculate the financial loss caused by machine downtime using downtime hours and cost per hour.",
        parameters: {
          type: "object",
          properties: {
            hours: {
              type: "number",
              description: "Total machine downtime duration in hours. Must be a positive number.",
            },
            cost_per_hour: {
              type: "number",
              description: "Financial cost incurred per hour of downtime. Must be a non-negative number.",
            },
          },
          required: ["hours", "cost_per_hour"],
          additionalProperties: false,
        },
      },
    },
    inputSchema: calculateDowntimeInputSchema,
    outputSchema: calculateDowntimeResultSchema,
    execute: (args: unknown) => {
      const parsed = calculateDowntimeInputSchema.parse(args);
      return calculateDowntime(parsed) as unknown as Record<string, unknown>;
    },
  },
  {
    name: "estimate_repair_cost",
    definition: {
      type: "function",
      function: {
        name: "estimate_repair_cost",
        description:
          "Calculate the total estimated repair cost from parts cost and labor cost.",
        parameters: {
          type: "object",
          properties: {
            parts_cost: {
              type: "number",
              description: "Cost of replacement parts. Must be a non-negative number.",
            },
            labor_cost: {
              type: "number",
              description: "Cost of technician labor. Must be a non-negative number.",
            },
          },
          required: ["parts_cost", "labor_cost"],
          additionalProperties: false,
        },
      },
    },
    inputSchema: estimateRepairCostInputSchema,
    outputSchema: estimateRepairCostResultSchema,
    execute: (args: unknown) => {
      const parsed = estimateRepairCostInputSchema.parse(args);
      return estimateRepairCost(parsed) as unknown as Record<string, unknown>;
    },
  },
  {
    name: "generate_summary",
    definition: {
      type: "function",
      function: {
        name: "generate_summary",
        description:
          "Generate a concise summary of a maintenance report text using deterministic extractive summarization.",
        parameters: {
          type: "object",
          properties: {
            report_text: {
              type: "string",
              description: "The full maintenance report text to summarize.",
            },
          },
          required: ["report_text"],
          additionalProperties: false,
        },
      },
    },
    inputSchema: generateSummaryInputSchema,
    outputSchema: generateSummaryResultSchema,
    execute: (args: unknown) => {
      const parsed = generateSummaryInputSchema.parse(args);
      return generateSummary(parsed) as unknown as Record<string, unknown>;
    },
  },
];

// Using a Map avoids prototype-pollution / inherited key lookups (e.g., "__proto__", "toString")
const TOOL_REGISTRY = new Map<ToolName, RegisteredTool>(
  toolEntries.map((entry) => [entry.name, entry])
);

export function getToolDefinitions(): ChatCompletionTool[] {
  return toolEntries.map((entry) => entry.definition);
}

export function getRegisteredTool(name: string): RegisteredTool | null {
  const parsedName = toolNameSchema.safeParse(name);
  if (!parsedName.success) {
    return null;
  }
  return TOOL_REGISTRY.get(parsedName.data) ?? null;
}

export function getRegisteredToolNames(): ToolName[] {
  return Array.from(TOOL_REGISTRY.keys());
}
