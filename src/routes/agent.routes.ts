import { randomUUID } from "node:crypto";
import { Router, type Request, type Response, type NextFunction } from "express";
import { executeAgentRequestSchema } from "../schemas/request.schema";
import { runAgent } from "../services/agent.service";
import type { LLMService } from "../services/llm.service";
import { logger } from "../utils/logger";

export function createAgentRouter(llmService: LLMService): Router {
  const router = Router();

  router.post(
    "/execute",
    async (req: Request, res: Response, next: NextFunction) => {
      const requestId = randomUUID();
      res.locals.requestId = requestId;

      try {
        const parsed = executeAgentRequestSchema.parse(req.body);

        logger.info("request_received", requestId, {
          path: req.originalUrl,
          message_length: parsed.message.length,
        });

        const result = await runAgent(parsed.message, llmService, { requestId });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
