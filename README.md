# Intelligent Maintenance Assistant (Structured Tool Calling & Function Execution)

A focused Node.js + Express + TypeScript backend demonstrating **controlled LLM native tool calling** with **Gemini** (via its OpenAI-compatible endpoint), **strict Zod runtime validation**, a **centralized tool registry**, and **structured logging**.

---

## Architecture & Request Lifecycle

1. Client sends `POST /api/agent/execute` with `{ "message": "..." }`.
2. Express validates the request body with Zod (`executeAgentRequestSchema`).
3. `agent.service.ts` sends the system prompt, user message, and tool definitions to Gemini via the OpenAI SDK (`tool_choice: "auto"`).
4. Gemini decides whether a tool is needed:
   - **No tool needed:** returns a direct answer with `tool_used: null` and `result: null`.
   - **Tool call(s) requested:** returns structured tool name(s) and JSON argument strings.
5. Backend validates the tool name against the explicit `Map`-based **tool registry** (`src/tools/toolRegistry.ts`).
6. Backend safely parses JSON arguments and validates them with strict Zod schemas (`.strict()`, `.finite()`, no coercion).
7. Backend executes the registered TypeScript function and validates its output.
8. Backend sends the tool result(s) back to Gemini to generate the final natural-language `message`.
9. Backend validates the final API response with `agentSuccessResponseSchema`, logs the full trace, and returns JSON.

> **Security principle:** The LLM only *decides* and *proposes* arguments. It never executes code. No `eval()`, `new Function()`, or dynamic execution is used.

---

## Implemented Tools

| Tool | Arguments (Zod-validated) | Output | Implementation |
| :--- | :--- | :--- | :--- |
| `calculate_downtime` | `hours` (`> 0`), `cost_per_hour` (`>= 0`) | `{ downtime_hours, cost_per_hour, total_loss }` | Deterministic math |
| `estimate_repair_cost` | `parts_cost` (`>= 0`), `labor_cost` (`>= 0`) | `{ parts_cost, labor_cost, total_repair_cost }` | Deterministic math |
| `generate_summary` | `report_text` (non-empty string, max `5000` chars) | `{ summary }` | Deterministic extractive summarizer (no second LLM call) |

### Extractive Summarizer Highlights (`generate_summary`)
- Abbreviation- and decimal-safe sentence splitting
- Case-insensitive duplicate sentence removal
- Stop-word filtering and exclusion of filler-only sentences
- Normalized report-wide term-frequency scoring with minimal position tie-breakers (`+0.15` first, `+0.05` last)
- Pronoun context preservation (`It`, `This`, `They`, `These`, `Those`, `That`)
- Original sentence order preserved and capped at `400` characters

---

## Setup & Running Locally

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment variables
Copy `.env.example` to `.env` and add your Gemini API key:
```bash
cp .env.example .env
```

```env
PORT=3000
LLM_API_KEY=your_gemini_api_key_here
LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
LLM_MODEL=gemini-3.5-flash-lite
MAX_AGENT_ITERATIONS=5
```

### 3. Build, test, and run
```bash
npm run build   # Compile TypeScript to dist/
npm test        # Run all unit, validation, registry, and mocked HTTP integration tests
npm run dev     # Start dev server with watch mode
npm start       # Run compiled server (dist/server.js)
```

---

## API Endpoints

### `GET /health`
Returns server status:
```json
{
  "success": true,
  "status": "ok",
  "timestamp": "2026-12-27T18:30:00.000Z"
}
```

### `POST /api/agent/execute`

**Request:**
```json
{
  "message": "Calculate downtime loss for 5 hours at 2000 per hour"
}
```

**Single-tool response:**
```json
{
  "success": true,
  "message": "Downtime calculation completed successfully. Total loss is 10000.",
  "tool_used": "calculate_downtime",
  "result": {
    "downtime_hours": 5,
    "cost_per_hour": 2000,
    "total_loss": 10000
  }
}
```

**No-tool response:**
```json
{
  "success": true,
  "message": "Preventive maintenance helps reduce unexpected equipment downtime.",
  "tool_used": null,
  "result": null
}
```

**Multi-tool response:**
```json
{
  "success": true,
  "message": "Downtime loss is 4000 and estimated repair cost is 4500.",
  "tool_used": null,
  "result": null,
  "tool_results": [
    {
      "tool_used": "calculate_downtime",
      "result": { "downtime_hours": 4, "cost_per_hour": 1000, "total_loss": 4000 }
    },
    {
      "tool_used": "estimate_repair_cost",
      "result": { "parts_cost": 3000, "labor_cost": 1500, "total_repair_cost": 4500 }
    }
  ]
}
```

**Error response:**
```json
{
  "success": false,
  "error": {
    "code": "TOOL_VALIDATION_ERROR",
    "message": "Invalid arguments for tool 'calculate_downtime'.",
    "details": ["hours: hours must be a positive number."]
  }
}
```

---

## Postman Test Cases

After setting `LLM_API_KEY` in `.env` and starting the server (`npm run dev`):

| Scenario | `message` | Expected `tool_used` |
| :--- | :--- | :--- |
| Downtime | `"Calculate downtime loss for 5 hours at 2000 per hour"` | `"calculate_downtime"` (`total_loss: 10000`) |
| Repair cost | `"Estimate repair cost with parts costing 5000 and labor costing 2500"` | `"estimate_repair_cost"` (`total_repair_cost: 7500`) |
| Summary | `"Summarize this report: The production machine stopped because of overheating. The maintenance team inspected the cooling system and replaced a damaged component."` | `"generate_summary"` |
| Natural phrasing | `"Our press was offline for 3.5 hours and every hour costs 1200. How much did we lose?"` | `"calculate_downtime"` (`total_loss: 4200`) |
| No tool | `"What is preventive maintenance?"` | `null` |
| Multi-tool | `"Calculate 4 hours downtime at 1000/hr and repair cost with 3000 parts and 1500 labor."` | `null` with `tool_results` (2 entries) |
| Validation error | `{ "message": "" }` | `400 VALIDATION_ERROR` |

---

## Structured Logging

Every request logs JSON lines with a correlation `requestId` and automatic secret redaction:
- `request_received`
- `model_decision` (`iteration`, `tool_requested`, `selected_tools`)
- `tool_arguments` (`tool_name`, `arguments`, `validation_status`, `execution_status`, `result`)
- `final_response` (`success`, `tool_used`, `result` / `tool_results`, `message`)
- Safe error events (`request_error`, `validation_error`, `llm_api_error`, `unhandled_error`)
