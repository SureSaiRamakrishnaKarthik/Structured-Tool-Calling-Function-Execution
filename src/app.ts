import express, { type Express } from "express";
import { createAgentRouter } from "./routes/agent.routes";
import { createLLMService, type LLMService } from "./services/llm.service";
import { errorHandler, AppError } from "./middleware/errorHandler";

export function createApp(
  llmService: LLMService = createLLMService()
): Express {
  const app = express();

  app.use(express.json({ limit: "100kb" }));

  app.get("/health", (_req, res) => {
    res.status(200).json({
      success: true,
      status: "ok",
      timestamp: new Date().toISOString(),
    });
  });

  app.use("/api/agent", createAgentRouter(llmService));

  app.use((_req, _res, next) => {
    next(new AppError(404, "NOT_FOUND", "Endpoint not found."));
  });

  app.use(errorHandler);

  return app;
}
