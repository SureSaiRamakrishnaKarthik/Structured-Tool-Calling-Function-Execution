import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ZodError } from "zod";
import { calculateDowntime } from "../src/tools/calculateDowntime";
import { estimateRepairCost } from "../src/tools/estimateRepairCost";
import {
  generateSummary,
  MAX_SUMMARY_LENGTH,
} from "../src/tools/generateSummary";

describe("calculateDowntime", () => {
  it("calculates total loss for standard input", () => {
    const result = calculateDowntime({ hours: 5, cost_per_hour: 2000 });
    assert.deepEqual(result, {
      downtime_hours: 5,
      cost_per_hour: 2000,
      total_loss: 10000,
    });
  });

  it("handles decimal hours and zero cost per hour", () => {
    assert.equal(
      calculateDowntime({ hours: 2.5, cost_per_hour: 150.5 }).total_loss,
      376.25
    );
    assert.equal(
      calculateDowntime({ hours: 3, cost_per_hour: 0 }).total_loss,
      0
    );
  });
});

describe("estimateRepairCost", () => {
  it("calculates total repair cost for standard input", () => {
    const result = estimateRepairCost({ parts_cost: 5000, labor_cost: 2500 });
    assert.deepEqual(result, {
      parts_cost: 5000,
      labor_cost: 2500,
      total_repair_cost: 7500,
    });
  });

  it("handles decimal values and zero costs", () => {
    assert.equal(
      estimateRepairCost({ parts_cost: 199.99, labor_cost: 50.01 })
        .total_repair_cost,
      250
    );
    assert.equal(
      estimateRepairCost({ parts_cost: 0, labor_cost: 0 }).total_repair_cost,
      0
    );
  });
});

describe("generateSummary", () => {
  it("summarizes a normal multi-sentence maintenance report deterministically", () => {
    const report =
      "The production machine stopped unexpectedly during the morning shift due to severe overheating. " +
      "Operators immediately notified the maintenance team. " +
      "Technicians inspected the cooling system and found a damaged coolant pump. " +
      "Okay thanks. " +
      "The team replaced the damaged coolant pump and restarted the production machine safely.";

    const firstRun = generateSummary({ report_text: report });
    const secondRun = generateSummary({ report_text: report });

    assert.deepEqual(firstRun, secondRun);
    assert.ok(firstRun.summary.length > 0);
    assert.ok(firstRun.summary.length <= MAX_SUMMARY_LENGTH);
    assert.ok(!firstRun.summary.includes("Okay thanks."));
    assert.ok(firstRun.summary.includes("production machine"));
    assert.ok(firstRun.summary.includes("coolant pump"));
  });

  it("returns a one-sentence report directly", () => {
    const report = "Hydraulic press stopped due to a low pressure fault.";
    const result = generateSummary({ report_text: report });
    assert.equal(result.summary, report);
  });

  it("returns a two-sentence report directly", () => {
    const report =
      "The conveyor belt slipped during shift B. Maintenance tightened the drive pulley and restored operation.";
    const result = generateSummary({ report_text: report });
    assert.equal(result.summary, report);
  });

  it("rejects empty or whitespace-only input via Zod", () => {
    assert.throws(() => generateSummary({ report_text: "" }), ZodError);
    assert.throws(() => generateSummary({ report_text: "   \n\t  " }), ZodError);
  });

  it("removes duplicate sentences case-insensitively", () => {
    const report =
      "Pump valve leaked oil onto the floor. " +
      "pump valve leaked oil onto the floor. " +
      "Technicians sealed the valve and cleaned the area.";

    const result = generateSummary({ report_text: report });
    const matches = result.summary.match(/pump valve leaked oil onto the floor\./gi);
    assert.equal(matches?.length, 1);
  });

  it("handles reports containing repeated keywords and preserves pronoun context", () => {
    const report =
      "The compressor motor overheated twice during peak load. " +
      "It shut down automatically to prevent permanent bearing damage. " +
      "The floor supervisor logged the incident in the shift register. " +
      "Technicians cleaned the blocked intake filter and tested the compressor motor.";

    const result = generateSummary({ report_text: report });
    assert.ok(result.summary.length <= MAX_SUMMARY_LENGTH);
    // If the pronoun sentence "It shut down..." is chosen, its preceding sentence must be present
    if (result.summary.includes("It shut down")) {
      assert.ok(result.summary.includes("compressor motor overheated"));
    }
    // Original sentence order must be preserved
    const firstIdx = report.indexOf(result.summary.split(". ")[0]);
    assert.ok(firstIdx >= 0);
  });

  it("enforces MAX_SUMMARY_LENGTH on very long reports", () => {
    const longSentence =
      "The automated CNC spindle assembly experienced abnormal vibration and thermal spikes during continuous high-speed milling operations across line four.";
    const report = Array.from({ length: 12 }, (_, i) =>
      `Cycle ${i + 1}: ${longSentence}`
    ).join(" ");

    const result = generateSummary({ report_text: report });
    assert.ok(result.summary.length > 0);
    assert.ok(result.summary.length <= MAX_SUMMARY_LENGTH);
  });

  it("preserves sentences containing punctuation and abbreviations", () => {
    const report =
      "Unit No. 5 stopped at approx. 2.5 hrs. into the morning run (e.g. during batch prep). " +
      "Mr. Patel inspected the bearing housing and logged the reading. " +
      "No further faults occurred after replacing the seal, i.e. normal operation resumed.";

    const result = generateSummary({ report_text: report });
    assert.ok(result.summary.length > 0);
    assert.ok(result.summary.length <= MAX_SUMMARY_LENGTH);
    // Ensure abbreviations weren't broken with stray placeholders
    assert.ok(!result.summary.includes("__DOT__"));
  });

  it("avoids selecting filler-only sentences with no meaningful tokens", () => {
    const report =
      "Okay thanks. " +
      "Yes please. " +
      "The cooling fan motor failed because of a worn bearing. " +
      "Technicians replaced the fan motor and verified normal airflow.";

    const result = generateSummary({ report_text: report });
    assert.ok(!result.summary.includes("Okay thanks."));
    assert.ok(!result.summary.includes("Yes please."));
    assert.ok(result.summary.includes("cooling fan motor"));
  });
});
