import dotenv from "dotenv";
import OpenAI from "openai";

dotenv.config();

export interface AppConfig {
  port: number;
  llmApiKey: string;
  llmBaseUrl: string;
  llmModel: string;
  maxAgentIterations: number;
}

export function loadConfig(): AppConfig {
  const port = Number(process.env.PORT ?? 3000);
  const maxIterationsRaw = Number(process.env.MAX_AGENT_ITERATIONS ?? 5);

  return {
    port: Number.isFinite(port) && port > 0 ? port : 3000,
    llmApiKey: (process.env.LLM_API_KEY ?? "").trim(),
    llmBaseUrl:
      (process.env.LLM_BASE_URL ?? "").trim() ||
      "https://generativelanguage.googleapis.com/v1beta/openai/",
    llmModel: (process.env.LLM_MODEL ?? "").trim() || "gemini-3.5-flash-lite",
    maxAgentIterations:
      Number.isFinite(maxIterationsRaw) && maxIterationsRaw >= 1
        ? Math.floor(maxIterationsRaw)
        : 5,
  };
}

let cachedClient: OpenAI | null = null;

export function getOpenAIClient(config: AppConfig = loadConfig()): OpenAI {
  if (!config.llmApiKey) {
    throw new Error(
      "LLM_API_KEY is not configured. Set it in your .env file before calling the agent."
    );
  }

  if (!cachedClient) {
    cachedClient = new OpenAI({
      apiKey: config.llmApiKey,
      baseURL: config.llmBaseUrl,
    });
  }

  return cachedClient;
}
