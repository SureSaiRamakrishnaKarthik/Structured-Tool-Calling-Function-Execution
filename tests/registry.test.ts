import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  getRegisteredTool,
  getRegisteredToolNames,
  getToolDefinitions,
} from "../src/tools/toolRegistry";

describe("toolRegistry", () => {
  it("registers exactly the three approved tools", () => {
    assert.deepEqual(getRegisteredToolNames(), [
      "calculate_downtime",
      "estimate_repair_cost",
      "generate_summary",
    ]);
    assert.equal(getToolDefinitions().length, 3);
  });

  it("rejects unregistered tool names and prototype keys", () => {
    assert.equal(getRegisteredTool("delete_all"), null);
    assert.equal(getRegisteredTool("__proto__"), null);
    assert.equal(getRegisteredTool("toString"), null);
    assert.equal(getRegisteredTool("constructor"), null);
  });

  it("executes a registered tool safely and rejects invalid args", () => {
    const tool = getRegisteredTool("calculate_downtime");
    assert.ok(tool);
    assert.deepEqual(tool.execute({ hours: 5, cost_per_hour: 2000 }), {
      downtime_hours: 5,
      cost_per_hour: 2000,
      total_loss: 10000,
    });
    assert.throws(() => tool.execute({ hours: -5, cost_per_hour: 2000 }));
  });
});
