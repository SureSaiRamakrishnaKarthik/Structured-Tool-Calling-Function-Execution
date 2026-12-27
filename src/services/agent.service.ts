import { randomUUID } from "node:crypto";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { ZodError } from "zod";
import { loadConfig } from "../config/llm";
import {
  agentSuccessResponseSchema,
  type AgentSuccessResponse,
  type ToolExecutionRecord,
} from "../schemas/response.schema";
import {
  getRegisteredTool,
  getToolDefinitions,
} from "../tools/toolRegistry";
import { AppError, formatZodErrors } from "../middleware/errorHandler";
import { logger } from "../utils/logger";
import {
  SYSTEM_PROMPT,
  type LLMService,
} from "./llm.service";

export interface ExecuteAgentOptions {
  requestId?: string;
  maxIterations?: number;
}

function parseRawArguments(raw: string): unknown {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    throw new Error("Tool arguments string is empty.");
  }
  return JSON.parse(raw);
}

export async function runAgent(
  userMessage: string,
  llmService: LLMService,
  options: ExecuteAgentOptions = {}
): Promise<AgentSuccessResponse> {
  const config = loadConfig();
  const requestId = options.requestId ?? randomUUID();
  const maxIterations = options.maxIterations ?? config.maxAgentIterations;
  const tools = getToolDefinitions();

  const messages: ChatCompletionMessageParam[] = [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: userMessage },
  ];

  const executedRecords: ToolExecutionRecord[] = [];

  for (let iteration = 1; iteration <= maxIterations; iteration++) {
    const completion = await llmService.complete(messages, tools);

    // 1. Log model decision
    logger.info("model_decision", requestId, {
      iteration,
      tool_requested: completion.toolCalls.length > 0,
      selected_tools: completion.toolCalls.map((call) => call.function.name),
    });

    // If the LLM did not request any tool call, finalize the response
    if (completion.toolCalls.length === 0) {
      const messageText =
        completion.content?.trim() ||
        (executedRecords.length > 0
          ? "Tool execution completed successfully."
          : "No response text was returned by the assistant.");

      const rawResponse =
        executedRecords.length === 0
          ? {
              success: true as const,
              message: messageText,
              tool_used: null,
              result: null,
            }
          : executedRecords.length === 1
            ? {
                success: true as const,
                message: messageText,
                tool_used: executedRecords[0].tool_used,
                result: executedRecords[0].result,
              }
            : {
                success: true as const,
                message: messageText,
                tool_used: null,
                result: null,
                tool_results: executedRecords,
              };

      const validatedResponse = agentSuccessResponseSchema.safeParse(rawResponse);
      if (!validatedResponse.success) {
        logger.error("invalid_final_response", requestId, {
          details: formatZodErrors(validatedResponse.error),
        });
        throw new AppError(
          500,
          "INVALID_RESPONSE_FORMAT",
          "The final response did not match the expected schema."
        );
      }

      // 3. Log final response
      logger.info("final_response", requestId, {
        success: true,
        tool_used: validatedResponse.data.tool_used,
        ...(validatedResponse.data.tool_results
          ? { tool_results: validatedResponse.data.tool_results }
          : { result: validatedResponse.data.result }),
        message: validatedResponse.data.message,
      });

      return validatedResponse.data;
    }

    // Record the assistant's tool-call turn before appending tool outputs
    messages.push({
      role: "assistant",
      content: completion.content,
      tool_calls: completion.toolCalls,
    });

    for (const toolCall of completion.toolCalls) {
      const toolName = toolCall.function.name;
      const rawArguments = toolCall.function.arguments;

      // Validate tool name against explicit allowlist registry
      const registeredTool = getRegisteredTool(toolName);
      if (!registeredTool) {
        logger.warn("tool_arguments", requestId, {
          tool_name: toolName,
          raw_arguments: rawArguments,
          validation_status: "failed",
          execution_status: "rejected_unknown_tool",
        });
        throw new AppError(
          400,
          "INVALID_TOOL_NAME",
          `Requested tool '${toolName}' is not registered.`
        );
      }

      // Parse JSON arguments safely
      let parsedJson: unknown;
      try {
        parsedJson = parseRawArguments(rawArguments);
      } catch {
        logger.warn("tool_arguments", requestId, {
          tool_name: toolName,
          raw_arguments: rawArguments,
          validation_status: "failed",
          execution_status: "rejected_malformed_json",
        });
        throw new AppError(
          400,
          "MALFORMED_TOOL_ARGUMENTS",
          `Tool '${toolName}' received malformed JSON arguments.`
        );
      }

      // Strict Zod validation immediately before execution
      const validationResult = registeredTool.inputSchema.safeParse(parsedJson);
      if (!validationResult.success) {
        const details = formatZodErrors(validationResult.error);
        logger.warn("tool_arguments", requestId, {
          tool_name: toolName,
          raw_arguments: parsedJson,
          validation_status: "failed",
          validation_errors: details,
          execution_status: "rejected_validation",
        });
        throw new AppError(
          400,
          "TOOL_VALIDATION_ERROR",
          `Invalid arguments for tool '${toolName}'.`,
          details
        );
      }

      // Execute registered backend function
      let executionResult: Record<string, unknown>;
      try {
        executionResult = registeredTool.execute(validationResult.data);
      } catch (err) {
        logger.error("tool_arguments", requestId, {
          tool_name: toolName,
          raw_arguments: validationResult.data,
          validation_status: "passed",
          execution_status: "failed",
          error: err instanceof Error ? err.message : "Unknown execution error",
        });
        throw new AppError(
          500,
          "TOOL_EXECUTION_ERROR",
          `Tool '${toolName}' failed during execution.`
        );
      }

      // Validate tool output structure
      const outputValidation = registeredTool.outputSchema.safeParse(executionResult);
      if (!outputValidation.success) {
        logger.error("tool_arguments", requestId, {
          tool_name: toolName,
          raw_arguments: validationResult.data,
          validation_status: "passed",
          execution_status: "failed_output_validation",
          details:
            outputValidation.error instanceof ZodError
              ? formatZodErrors(outputValidation.error)
              : [],
        });
        throw new AppError(
          500,
          "TOOL_OUTPUT_VALIDATION_ERROR",
          `Tool '${toolName}' produced an invalid output structure.`
        );
      }

      // 2. Log tool arguments + success status
      logger.info("tool_arguments", requestId, {
        tool_name: toolName,
        arguments: validationResult.data,
        validation_status: "passed",
        execution_status: "success",
        result: outputValidation.data,
      });

      executedRecords.push({
        tool_used: registeredTool.name,
        result: outputValidation.data as Record<string, unknown>,
      });

      // Return structured tool result back to the LLM
      messages.push({
        role: "tool",
        tool_call_id: toolCall.id,
        content: JSON.stringify(outputValidation.data),
      });
    }
  }

  logger.error("max_iterations_exceeded", requestId, { maxIterations });
  throw new AppError(
    502,
    "MAX_ITERATIONS_EXCEEDED",
    `Agent exceeded maximum allowed orchestration iterations (${maxIterations}).`
  );
}
