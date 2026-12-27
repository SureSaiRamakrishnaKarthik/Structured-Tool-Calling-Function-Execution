import type {
  ChatCompletionMessageParam,
  ChatCompletionTool,
  ChatCompletionMessageToolCall,
} from "openai/resources/chat/completions";
import { getOpenAIClient, loadConfig } from "../config/llm";

export interface LLMCompletionResult {
  content: string | null;
  toolCalls: ChatCompletionMessageToolCall[];
}

export interface LLMService {
  complete(
    messages: ChatCompletionMessageParam[],
    tools: ChatCompletionTool[]
  ): Promise<LLMCompletionResult>;
}

export const SYSTEM_PROMPT = [
  "You are an Intelligent Maintenance Assistant.",
  "You help users with industrial maintenance calculations and report summaries.",
  "Use the provided tools ONLY when the user's request genuinely requires them:",
  "- Use calculate_downtime when calculating financial loss from machine downtime hours and cost per hour.",
  "- Use estimate_repair_cost when calculating total repair cost from parts cost and labor cost.",
  "- Use generate_summary when summarizing a maintenance report.",
  "If a question does not require any tool (for example, general maintenance advice), answer directly without calling a tool.",
  "Never invent tool arguments that the user did not provide. If required values are missing, ask a brief clarifying question instead of calling a tool.",
  "After receiving tool execution results, write a concise, clear final answer reflecting the exact returned values.",
].join("\n");

export function createLLMService(): LLMService {
  return {
    async complete(
      messages: ChatCompletionMessageParam[],
      tools: ChatCompletionTool[]
    ): Promise<LLMCompletionResult> {
      const config = loadConfig();
      const client = getOpenAIClient(config);

      const response = await client.chat.completions.create({
        model: config.llmModel,
        messages,
        tools,
        tool_choice: "auto",
        temperature: 0,
      });

      const choice = response.choices[0]?.message;
      if (!choice) {
        throw new Error("LLM returned an empty response without a message.");
      }

      return {
        content: choice.content ?? null,
        toolCalls: choice.tool_calls ?? [],
      };
    },
  };
}
