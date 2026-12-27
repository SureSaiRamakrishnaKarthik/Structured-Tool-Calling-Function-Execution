import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { executeAgentRequestSchema } from "../src/schemas/request.schema";
import {
  calculateDowntimeInputSchema,
  estimateRepairCostInputSchema,
  generateSummaryInputSchema,
  MAX_REPORT_LENGTH,
  toolNameSchema,
} from "../src/schemas/tool.schema";
import {
  agentErrorResponseSchema,
  agentSuccessResponseSchema,
} from "../src/schemas/response.schema";

describe("executeAgentRequestSchema", () => {
  it("accepts a valid trimmed message", () => {
    const parsed = executeAgentRequestSchema.parse({
      message: "  Calculate downtime for 5 hours at 2000 per hour  ",
    });
    assert.equal(
      parsed.message,
      "Calculate downtime for 5 hours at 2000 per hour"
    );
  });

  it("rejects empty messages and unexpected properties", () => {
    assert.equal(executeAgentRequestSchema.safeParse({ message: "" }).success, false);
    assert.equal(
      executeAgentRequestSchema.safeParse({ message: "   " }).success,
      false
    );
    assert.equal(
      executeAgentRequestSchema.safeParse({ message: "hi", extra: true }).success,
      false
    );
  });
});

describe("tool argument schemas (strict)", () => {
  it("accepts valid calculate_downtime args", () => {
    assert.equal(
      calculateDowntimeInputSchema.safeParse({ hours: 5, cost_per_hour: 2000 })
        .success,
      true
    );
    assert.equal(
      calculateDowntimeInputSchema.safeParse({ hours: 1, cost_per_hour: 0 })
        .success,
      true
    );
  });

  it("rejects invalid calculate_downtime args", () => {
    const cases: unknown[] = [
      { hours: -5, cost_per_hour: 2000 }, // negative hours
      { hours: 0, cost_per_hour: 2000 }, // zero hours (must be positive)
      { hours: 5, cost_per_hour: -100 }, // negative cost_per_hour
      { hours: "5", cost_per_hour: 2000 }, // string instead of number
      { hours: 5, cost_per_hour: "2000" }, // string instead of number
      { hours: null, cost_per_hour: 2000 }, // null
      { hours: NaN, cost_per_hour: 2000 }, // non-finite
      { hours: Infinity, cost_per_hour: 2000 }, // non-finite
      { hours: 5 }, // missing required arg
      { hours: 5, cost_per_hour: 2000, currency: "USD" }, // unexpected prop
    ];

    for (const input of cases) {
      assert.equal(
        calculateDowntimeInputSchema.safeParse(input).success,
        false,
        `Expected rejection for ${JSON.stringify(input)}`
      );
    }
  });

  it("validates estimate_repair_cost args strictly", () => {
    assert.equal(
      estimateRepairCostInputSchema.safeParse({
        parts_cost: 5000,
        labor_cost: 2500,
      }).success,
      true
    );
    assert.equal(
      estimateRepairCostInputSchema.safeParse({ parts_cost: -1, labor_cost: 100 })
        .success,
      false
    );
    assert.equal(
      estimateRepairCostInputSchema.safeParse({
        parts_cost: 5000,
        labor_cost: 2500,
        tax: 10,
      }).success,
      false
    );
  });

  it("validates generate_summary args strictly", () => {
    assert.equal(
      generateSummaryInputSchema.safeParse({
        report_text: "Machine overheated and stopped.",
      }).success,
      true
    );
    assert.equal(
      generateSummaryInputSchema.safeParse({ report_text: "" }).success,
      false
    );
    assert.equal(
      generateSummaryInputSchema.safeParse({
        report_text: "a".repeat(MAX_REPORT_LENGTH + 1),
      }).success,
      false
    );
    assert.equal(
      generateSummaryInputSchema.safeParse({
        report_text: "Valid text.",
        extra_field: "nope",
      }).success,
      false
    );
  });

  it("accepts only registered tool names", () => {
    assert.equal(toolNameSchema.safeParse("calculate_downtime").success, true);
    assert.equal(toolNameSchema.safeParse("estimate_repair_cost").success, true);
    assert.equal(toolNameSchema.safeParse("generate_summary").success, true);
    assert.equal(toolNameSchema.safeParse("delete_database").success, false);
  });
});

describe("response schemas", () => {
  it("validates single-tool and no-tool success responses", () => {
    assert.equal(
      agentSuccessResponseSchema.safeParse({
        success: true,
        message: "Downtime calculation completed successfully.",
        tool_used: "calculate_downtime",
        result: { downtime_hours: 5, cost_per_hour: 2000, total_loss: 10000 },
      }).success,
      true
    );
    assert.equal(
      agentSuccessResponseSchema.safeParse({
        success: true,
        message: "Preventive maintenance helps reduce unplanned downtime.",
        tool_used: null,
        result: null,
      }).success,
      true
    );
  });

  it("rejects invalid success response shapes and validates error responses", () => {
    assert.equal(
      agentSuccessResponseSchema.safeParse({
        success: true,
        message: "Bad tool name",
        tool_used: "unknown_tool",
        result: null,
      }).success,
      false
    );
    assert.equal(
      agentErrorResponseSchema.safeParse({
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid tool arguments.",
          details: ["hours: hours must be a positive number."],
        },
      }).success,
      true
    );
  });
});
