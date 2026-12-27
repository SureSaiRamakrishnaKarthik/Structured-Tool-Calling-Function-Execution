import type { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import { agentErrorResponseSchema } from "../schemas/response.schema";
import { logger } from "../utils/logger";

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: string[];

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: string[]
  ) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function formatZodErrors(error: ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join(".") : "input";
    return `${path}: ${issue.message}`;
  });
}

function sendErrorResponse(
  res: Response,
  statusCode: number,
  code: string,
  message: string,
  details?: string[]
): void {
  const payload = agentErrorResponseSchema.parse({
    success: false,
    error: {
      code,
      message,
      ...(details && details.length > 0 ? { details } : {}),
    },
  });

  res.status(statusCode).json(payload);
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const requestId =
    typeof res.locals.requestId === "string" ? res.locals.requestId : undefined;

  if (err instanceof AppError) {
    logger.error("request_error", requestId, {
      code: err.code,
      statusCode: err.statusCode,
      message: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
    sendErrorResponse(res, err.statusCode, err.code, err.message, err.details);
    return;
  }

  if (err instanceof ZodError) {
    const details = formatZodErrors(err);
    logger.warn("validation_error", requestId, { details });
    sendErrorResponse(
      res,
      400,
      "VALIDATION_ERROR",
      "Request validation failed.",
      details
    );
    return;
  }

  // Handle malformed JSON body from express.json()
  if (
    err instanceof SyntaxError &&
    typeof err === "object" &&
    err !== null &&
    "body" in err
  ) {
    logger.warn("invalid_json_body", requestId, { path: req.path });
    sendErrorResponse(
      res,
      400,
      "INVALID_JSON",
      "Request body contains invalid JSON."
    );
    return;
  }

  // OpenAI-compatible SDK API errors (never leak headers/keys/stack traces)
  if (typeof err === "object" && err !== null && "status" in err) {
    const apiErr = err as { status?: number; message?: string };
    const status = typeof apiErr.status === "number" ? apiErr.status : 502;

    logger.error("llm_api_error", requestId, {
      status,
      message:
        status === 401
          ? "Authentication failed with LLM provider."
          : "LLM provider request failed.",
    });

    if (status === 401 || status === 403) {
      sendErrorResponse(
        res,
        502,
        "LLM_AUTH_ERROR",
        "LLM API authentication failed. Please check LLM_API_KEY configuration."
      );
      return;
    }

    sendErrorResponse(
      res,
      502,
      "LLM_API_ERROR",
      "The LLM service is currently unavailable. Please try again later."
    );
    return;
  }

  // Generic safe fallback — never expose internal stack traces
  logger.error("unhandled_error", requestId, {
    message: err instanceof Error ? err.message : "Unknown error",
  });

  sendErrorResponse(
    res,
    500,
    "INTERNAL_SERVER_ERROR",
    "An unexpected error occurred while processing the request."
  );
}
