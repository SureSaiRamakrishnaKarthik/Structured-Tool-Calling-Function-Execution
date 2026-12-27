import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { ChatCompletionMessageToolCall } from "openai/resources/chat/completions";
import { createApp } from "../src/app";
import { runAgent } from "../src/services/agent.service";
import type { LLMCompletionResult, LLMService } from "../src/services/llm.service";
import { AppError } from "../src/middleware/errorHandler";

function makeToolCall(
  id: string,
  name: string,
  args: string
): ChatCompletionMessageToolCall {
  return {
    id,
    type: "function",
    function: { name, arguments: args },
  };
}

function createMockLLM(responses: LLMCompletionResult[]): LLMService {
  let index = 0;
  return {
    async complete() {
      const next = responses[index++];
      if (!next) {
        throw new Error("Mock LLM ran out of scripted responses.");
      }
      return next;
    },
  };
}

describe("runAgent orchestration", () => {
  it("executes calculate_downtime and returns structured response", async () => {
    const llm = createMockLLM([
      {
        content: null,
        toolCalls: [
          makeToolCall(
            "call_1",
            "calculate_downtime",
            JSON.stringify({ hours: 5, cost_per_hour: 2000 })
          ),
        ],
      },
      {
        content: "Downtime calculation completed successfully. Total loss is 10000.",
        toolCalls: [],
      },
    ]);

    const res = await runAgent(
      "Calculate downtime loss for 5 hours at 2000 per hour",
      llm,
      { requestId: "test-1" }
    );

    assert.deepEqual(res, {
      success: true,
      message: "Downtime calculation completed successfully. Total loss is 10000.",
      tool_used: "calculate_downtime",
      result: {
        downtime_hours: 5,
        cost_per_hour: 2000,
        total_loss: 10000,
      },
    });
  });

  it("executes estimate_repair_cost and returns structured response", async () => {
    const llm = createMockLLM([
      {
        content: null,
        toolCalls: [
          makeToolCall(
            "call_2",
            "estimate_repair_cost",
            JSON.stringify({ parts_cost: 5000, labor_cost: 2500 })
          ),
        ],
      },
      {
        content: "The estimated total repair cost is 7500.",
        toolCalls: [],
      },
    ]);

    const res = await runAgent(
      "Estimate repair cost with parts costing 5000 and labor costing 2500",
      llm,
      { requestId: "test-2" }
    );

    assert.equal(res.tool_used, "estimate_repair_cost");
    assert.deepEqual(res.result, {
      parts_cost: 5000,
      labor_cost: 2500,
      total_repair_cost: 7500,
    });
  });

  it("executes generate_summary using deterministic backend summarizer", async () => {
    const report =
      "The production machine stopped because of overheating. The team replaced a damaged coolant pump.";
    const llm = createMockLLM([
      {
        content: null,
        toolCalls: [
          makeToolCall(
            "call_3",
            "generate_summary",
            JSON.stringify({ report_text: report })
          ),
        ],
      },
      {
        content: "Here is the concise maintenance report summary.",
        toolCalls: [],
      },
    ]);

    const res = await runAgent(`Summarize: ${report}`, llm, {
      requestId: "test-3",
    });

    assert.equal(res.tool_used, "generate_summary");
    assert.deepEqual(res.result, { summary: report });
  });

  it("handles questions requiring no tool", async () => {
    const llm = createMockLLM([
      {
        content: "Preventive maintenance reduces unexpected equipment failures.",
        toolCalls: [],
      },
    ]);

    const res = await runAgent("What is preventive maintenance?", llm, {
      requestId: "test-4",
    });

    assert.deepEqual(res, {
      success: true,
      message: "Preventive maintenance reduces unexpected equipment failures.",
      tool_used: null,
      result: null,
    });
  });

  it("handles multiple tool calls in a single turn", async () => {
    const llm = createMockLLM([
      {
        content: null,
        toolCalls: [
          makeToolCall(
            "call_a",
            "calculate_downtime",
            JSON.stringify({ hours: 4, cost_per_hour: 1000 })
          ),
          makeToolCall(
            "call_b",
            "estimate_repair_cost",
            JSON.stringify({ parts_cost: 3000, labor_cost: 1500 })
          ),
        ],
      },
      {
        content: "Downtime loss is 4000 and estimated repair cost is 4500.",
        toolCalls: [],
      },
    ]);

    const res = await runAgent(
      "Calculate 4 hours downtime at 1000/hr and repair cost for 3000 parts and 1500 labor.",
      llm,
      { requestId: "test-5" }
    );

    assert.equal(res.success, true);
    assert.equal(res.tool_used, null);
    assert.equal(res.result, null);
    assert.equal(res.tool_results?.length, 2);
    assert.deepEqual(res.tool_results?.[0], {
      tool_used: "calculate_downtime",
      result: { downtime_hours: 4, cost_per_hour: 1000, total_loss: 4000 },
    });
    assert.deepEqual(res.tool_results?.[1], {
      tool_used: "estimate_repair_cost",
      result: { parts_cost: 3000, labor_cost: 1500, total_repair_cost: 4500 },
    });
  });

  it("rejects unregistered tool names", async () => {
    const llm = createMockLLM([
      {
        content: null,
        toolCalls: [makeToolCall("call_bad", "drop_database", "{}")],
      },
    ]);

    await assert.rejects(
      () => runAgent("Drop the database", llm, { requestId: "test-6" }),
      (err: unknown) =>
        err instanceof AppError && err.code === "INVALID_TOOL_NAME"
    );
  });

  it("rejects malformed JSON tool arguments", async () => {
    const llm = createMockLLM([
      {
        content: null,
        toolCalls: [makeToolCall("call_bad_json", "calculate_downtime", "{hours: 5")],
      },
    ]);

    await assert.rejects(
      () => runAgent("Calculate downtime", llm, { requestId: "test-7" }),
      (err: unknown) =>
        err instanceof AppError && err.code === "MALFORMED_TOOL_ARGUMENTS"
    );
  });

  it("rejects invalid Zod arguments before execution", async () => {
    const llm = createMockLLM([
      {
        content: null,
        toolCalls: [
          makeToolCall(
            "call_bad_args",
            "calculate_downtime",
            JSON.stringify({ hours: -5, cost_per_hour: 2000, extra: true })
          ),
        ],
      },
    ]);

    await assert.rejects(
      () => runAgent("Calculate negative downtime", llm, { requestId: "test-8" }),
      (err: unknown) =>
        err instanceof AppError &&
        err.code === "TOOL_VALIDATION_ERROR" &&
        (err.details?.length ?? 0) >= 2
    );
  });

  it("enforces max iteration limit", async () => {
    const llm: LLMService = {
      async complete() {
        return {
          content: null,
          toolCalls: [
            makeToolCall(
              "loop",
              "calculate_downtime",
              JSON.stringify({ hours: 1, cost_per_hour: 100 })
            ),
          ],
        };
      },
    };

    await assert.rejects(
      () => runAgent("Loop forever", llm, { requestId: "test-9", maxIterations: 2 }),
      (err: unknown) =>
        err instanceof AppError && err.code === "MAX_ITERATIONS_EXCEEDED"
    );
  });
});

describe("HTTP API integration", () => {
  it("serves health, valid agent requests, validation errors, and LLM errors", async () => {
    let mode: "ok" | "auth_error" | "unavailable" = "ok";

    const mockLLM: LLMService = {
      async complete(messages) {
        if (mode === "auth_error") {
          const err = new Error("Unauthorized") as Error & { status: number };
          err.status = 401;
          throw err;
        }
        if (mode === "unavailable") {
          const err = new Error("Service Unavailable") as Error & { status: number };
          err.status = 503;
          throw err;
        }
        const hasToolResult = messages.some((m) => m.role === "tool");
        if (hasToolResult) {
          return {
            content: "Downtime loss is 10000.",
            toolCalls: [],
          };
        }
        return {
          content: null,
          toolCalls: [
            makeToolCall(
              "http_call_1",
              "calculate_downtime",
              JSON.stringify({ hours: 5, cost_per_hour: 2000 })
            ),
          ],
        };
      },
    };

    const app = createApp(mockLLM);
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once("listening", () => resolve()));

    try {
      const address = server.address();
      assert.ok(address && typeof address === "object");
      const baseUrl = `http://127.0.0.1:${address.port}`;

      // 1. Health endpoint
      const healthRes = await fetch(`${baseUrl}/health`);
      assert.equal(healthRes.status, 200);
      const healthBody = (await healthRes.json()) as { success: boolean; status: string };
      assert.equal(healthBody.success, true);
      assert.equal(healthBody.status, "ok");

      // 2. Successful agent execution
      const okRes = await fetch(`${baseUrl}/api/agent/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: "Calculate downtime loss for 5 hours at 2000 per hour",
        }),
      });
      assert.equal(okRes.status, 200);
      const okBody = (await okRes.json()) as {
        success: boolean;
        tool_used: string;
        result: { total_loss: number };
      };
      assert.equal(okBody.success, true);
      assert.equal(okBody.tool_used, "calculate_downtime");
      assert.equal(okBody.result.total_loss, 10000);

      // 3. Invalid request body
      const badRes = await fetch(`${baseUrl}/api/agent/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "" }),
      });
      assert.equal(badRes.status, 400);
      const badBody = (await badRes.json()) as {
        success: boolean;
        error: { code: string };
      };
      assert.equal(badBody.success, false);
      assert.equal(badBody.error.code, "VALIDATION_ERROR");

      // 4. LLM 401 auth error
      mode = "auth_error";
      const authRes = await fetch(`${baseUrl}/api/agent/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Hello" }),
      });
      assert.equal(authRes.status, 502);
      const authBody = (await authRes.json()) as { error: { code: string } };
      assert.equal(authBody.error.code, "LLM_AUTH_ERROR");

      // 5. LLM unavailable error
      mode = "unavailable";
      const downRes = await fetch(`${baseUrl}/api/agent/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Hello" }),
      });
      assert.equal(downRes.status, 502);
      const downBody = (await downRes.json()) as { error: { code: string } };
      assert.equal(downBody.error.code, "LLM_API_ERROR");

      // 6. Unknown endpoint 404
      const notFoundRes = await fetch(`${baseUrl}/does-not-exist`);
      assert.equal(notFoundRes.status, 404);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
