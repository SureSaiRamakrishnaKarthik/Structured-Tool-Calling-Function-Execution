import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app";
import { getOpenAIClient } from "../src/config/llm";
import { AppError } from "../src/middleware/errorHandler";
import { executeAgentRequestSchema } from "../src/schemas/request.schema";
import { estimateRepairCostInputSchema } from "../src/schemas/tool.schema";
import { runAgent } from "../src/services/agent.service";
import type { LLMService } from "../src/services/llm.service";
import { calculateDowntime } from "../src/tools/calculateDowntime";
import { estimateRepairCost } from "../src/tools/estimateRepairCost";
import { generateSummary } from "../src/tools/generateSummary";
import { logger } from "../src/utils/logger";

describe("QA edge cases — tools & overflow", () => {
  it("demonstrates numeric overflow produces Infinity on extreme inputs", () => {
    const downtimeOverflow = calculateDowntime({
      hours: Number.MAX_VALUE,
      cost_per_hour: 10,
    });
    assert.equal(Number.isFinite(downtimeOverflow.total_loss), false);

    const repairOverflow = estimateRepairCost({
      parts_cost: Number.MAX_VALUE,
      labor_cost: Number.MAX_VALUE,
    });
    assert.equal(Number.isFinite(repairOverflow.total_repair_cost), false);
  });

  it("handles generate_summary fallback when all sentences have only stop/filler words", () => {
    const result = generateSummary({
      report_text: "Okay thanks. Yes please. The and is.",
    });
    assert.equal(result.summary, "Okay thanks.");
  });

  it("rejects overflow output inside agent orchestration via outputSchema", async () => {
    const llm: LLMService = {
      async complete() {
        return {
          content: null,
          toolCalls: [
            {
              id: "overflow_1",
              type: "function",
              function: {
                name: "calculate_downtime",
                arguments: JSON.stringify({
                  hours: 1e308,
                  cost_per_hour: 1000,
                }),
              },
            },
          ],
        };
      },
    };

    await assert.rejects(
      () => runAgent("Huge downtime", llm, { requestId: "qa-overflow" }),
      (err: unknown) =>
        err instanceof AppError && err.code === "TOOL_OUTPUT_VALIDATION_ERROR"
    );
  });
});

describe("QA edge cases — Zod validation & config", () => {
  it("rejects invalid estimate_repair_cost types, null, NaN, Infinity, and missing args", () => {
    const cases: unknown[] = [
      { parts_cost: 100, labor_cost: -1 },
      { parts_cost: "100", labor_cost: 50 },
      { parts_cost: null, labor_cost: 50 },
      { parts_cost: NaN, labor_cost: 50 },
      { parts_cost: 100, labor_cost: Infinity },
      { parts_cost: 100 },
      {},
    ];

    for (const input of cases) {
      assert.equal(
        estimateRepairCostInputSchema.safeParse(input).success,
        false,
        `Expected rejection for ${JSON.stringify(input)}`
      );
    }
  });

  it("rejects missing message and non-string message types in request schema", () => {
    assert.equal(executeAgentRequestSchema.safeParse({}).success, false);
    assert.equal(
      executeAgentRequestSchema.safeParse({ message: 123 }).success,
      false
    );
    assert.equal(
      executeAgentRequestSchema.safeParse({ message: null }).success,
      false
    );
  });

  it("throws a safe error when LLM_API_KEY is missing", () => {
    assert.throws(
      () =>
        getOpenAIClient({
          port: 3000,
          llmApiKey: "",
          llmBaseUrl: "https://generativelanguage.googleapis.com/v1beta/openai/",
          llmModel: "gemini-3.5-flash-lite",
          maxAgentIterations: 5,
        }),
      /LLM_API_KEY is not configured/
    );
  });
});

describe("QA edge cases — logger redaction & malformed HTTP JSON", () => {
  it("redacts sensitive keys in structured logs", () => {
    const captured: string[] = [];
    const origLog = console.log;
    console.log = (msg?: unknown) => {
      captured.push(String(msg));
    };

    try {
      logger.info("redaction_test", "req-redact", {
        api_key: "super-secret-key",
        authorization: "Bearer secret-token",
        nested: { password: "pw", safe: "ok" },
      });
    } finally {
      console.log = origLog;
    }

    assert.equal(captured.length, 1);
    assert.ok(!captured[0].includes("super-secret-key"));
    assert.ok(!captured[0].includes("secret-token"));
    assert.ok(!captured[0].includes("pw"));
    assert.ok(captured[0].includes("[REDACTED]"));
    assert.ok(captured[0].includes("ok"));
  });

  it("returns 400 INVALID_JSON on malformed HTTP JSON and 500 without stack trace on unexpected error", async () => {
    const mockLLM: LLMService = {
      async complete() {
        throw new Error("Simulated unexpected network timeout");
      },
    };

    const app = createApp(mockLLM);
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once("listening", () => resolve()));

    try {
      const address = server.address();
      assert.ok(address && typeof address === "object");
      const baseUrl = `http://127.0.0.1:${address.port}`;

      // Malformed JSON body
      const badJsonRes = await fetch(`${baseUrl}/api/agent/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{bad json",
      });
      assert.equal(badJsonRes.status, 400);
      const badJsonBody = (await badJsonRes.json()) as {
        success: boolean;
        error: { code: string };
      };
      assert.equal(badJsonBody.success, false);
      assert.equal(badJsonBody.error.code, "INVALID_JSON");

      // Unexpected timeout/error -> 500 with no stack trace exposed
      const errRes = await fetch(`${baseUrl}/api/agent/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Hello" }),
      });
      assert.equal(errRes.status, 500);
      const errText = await errRes.text();
      assert.ok(!errText.includes("at "));
      const errBody = JSON.parse(errText) as {
        success: boolean;
        error: { code: string };
      };
      assert.equal(errBody.error.code, "INTERNAL_SERVER_ERROR");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
