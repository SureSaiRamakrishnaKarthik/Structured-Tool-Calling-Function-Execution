import { z } from "zod";

export const MAX_MESSAGE_LENGTH = 5000;

export const executeAgentRequestSchema = z
  .object({
    message: z
      .string()
      .trim()
      .min(1, "message must be a non-empty string.")
      .max(
        MAX_MESSAGE_LENGTH,
        `message must not exceed ${MAX_MESSAGE_LENGTH} characters.`
      ),
  })
  .strict();

export type ExecuteAgentRequest = z.infer<typeof executeAgentRequestSchema>;
