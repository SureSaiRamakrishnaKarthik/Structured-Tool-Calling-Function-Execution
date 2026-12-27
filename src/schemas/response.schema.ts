import { z } from "zod";
import { toolNameSchema } from "./tool.schema";

export const toolExecutionRecordSchema = z
  .object({
    tool_used: toolNameSchema,
    result: z.record(z.unknown()),
  })
  .strict();

export const agentSuccessResponseSchema = z
  .object({
    success: z.literal(true),
    message: z.string().min(1),
    tool_used: toolNameSchema.nullable(),
    result: z.record(z.unknown()).nullable(),
    tool_results: z.array(toolExecutionRecordSchema).optional(),
  })
  .strict();

export const agentErrorResponseSchema = z
  .object({
    success: z.literal(false),
    error: z
      .object({
        code: z.string().min(1),
        message: z.string().min(1),
        details: z.array(z.string()).optional(),
      })
      .strict(),
  })
  .strict();

export type ToolExecutionRecord = z.infer<typeof toolExecutionRecordSchema>;
export type AgentSuccessResponse = z.infer<typeof agentSuccessResponseSchema>;
export type AgentErrorResponse = z.infer<typeof agentErrorResponseSchema>;
