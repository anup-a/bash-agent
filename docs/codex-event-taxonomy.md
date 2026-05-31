# Codex event taxonomy + our SSE mapping (VERIFIED LIVE)

> Captured 2026-05-31. Two layers:
> 1. **CLI normalized JSON** (`--experimental-json`) — behavioral reference.
> 2. **Raw Responses-API SSE** — what bash-agent's `codexClient` parses (we call the backend directly). **Now verified by a real live call.**

## ✅ What works (verified)
- **Endpoint:** `POST https://chatgpt.com/backend-api/codex/responses`
- **Model:** `gpt-5.5` (also `gpt-5.2`). ❌ NOT `gpt-5.1*`, NOT any `*-codex` suffix — the ChatGPT-account backend 400s those: *"model is not supported when using Codex with a ChatGPT account."*
- **`instructions` is REQUIRED** — omitting it → 400 *"Instructions are required."*
- **`store: false`**, **`stream: true`**, content as `[{type:"input_text", text}]` (bare string content is rejected).
- Headers: `Authorization: Bearer`, `chatgpt-account-id`, `OpenAI-Beta: responses=experimental`, `originator: codex_cli_rs`, `session_id`, `Accept: text/event-stream`.

## Raw Responses SSE events (observed live, plain answer)
```
response.created
response.in_progress
response.output_item.added
response.content_part.added
response.output_text.delta            ← assistant token  → assistant_delta
response.output_text.done
response.content_part.done
response.reasoning_summary_part.added
response.reasoning_summary_text.delta ← reasoning summary → reasoning_delta
response.reasoning_summary_text.done
response.reasoning_text.delta         ← reasoning        → reasoning_delta
response.output_item.done             ← (function_call here) → tool_call
response.completed                    ← { response.usage } → turn_done
```
Each line is `data: <json>` with the type in the JSON's `type`. Stream ends with `data: [DONE]`.

**`usage`** lives at `response.usage = { input_tokens, output_tokens, total_tokens }` on the `response.completed` event.

## Our parser mapping (`codexClient.mapRawEvent`)
| Raw event | → AgentEvent |
|---|---|
| `response.output_text.delta` | `{kind:"text", delta}` |
| `response.reasoning_text.delta` / `response.reasoning_summary_text.delta` | `{kind:"reasoning", delta}` |
| `response.output_item.done` w/ item.type `function_call` | `{kind:"tool_call", callId, name, arguments}` |
| `response.completed` | `{kind:"done", usage}` |
| `error` / `response.failed` | `{kind:"error", message}` |
| anything else | `{kind:"raw", type, data}` (passthrough; logged for refinement) |

## CLI normalized format (reference only — `--experimental-json`)
```
thread.started → turn.started → item.completed(agent_message)
  → item.started/completed(command_execution: command, aggregated_output, exit_code, status)
  → item.completed(agent_message) → turn.completed(usage)
```
item types: `agent_message`, `command_execution`, `reasoning`, `error` (a non-fatal config-deprecation came through as an `error` item — **treat `error` items as data; only turn-level failures abort**).

## bash-agent SSE contract (daemon → browser)
`assistant_delta` · `reasoning_delta` · `tool_call` · `tool_awaiting_approval` · `tool_result` · `turn_done` · `error`
