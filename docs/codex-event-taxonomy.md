# Codex event taxonomy (REAL capture) + our SSE mapping

> Captured live 2026-05-31 via `codex exec --experimental-json` (CLI `codex-cli 0.133.0`). Files: `codex-stream-events.jsonl` (plain), `codex-stream-tool.jsonl` (tool run).
>
> ⚠️ **Two layers, don't confuse them:**
> 1. **CLI normalized JSON** (below) — what `--experimental-json` prints. Clean, high-level. This is our **behavioral reference** + a fallback if we ever shell out.
> 2. **Raw Responses-API SSE** — what `chatgpt.com/backend-api/codex/responses` streams when bash-agent calls it **directly** (no CLI). That's what `codexClient.ts`/`sseParse.ts` parse in M2. We confirm exact raw names on the first live call; the mapping target is our SSE contract at the bottom.

## CLI normalized wire shape
One JSON object per line. Top-level `type`; payload under `item` (for item events) or inline (`thread_id`, `usage`).

### Plain answer (captured ✅)
```json
{"type":"thread.started","thread_id":"…"}
{"type":"turn.started"}
{"type":"item.completed","item":{"id":"item_1","type":"agent_message","text":"hello"}}
{"type":"turn.completed","usage":{"input_tokens":24164,"cached_input_tokens":3456,"output_tokens":5,"reasoning_output_tokens":0}}
```

### Tool run (captured ✅ — "echo hi > hello.txt && cat hello.txt")
```json
{"type":"thread.started","thread_id":"…"}
{"type":"turn.started"}
{"type":"item.started","item":{"id":"item_1","type":"command_execution","command":"bash -lc 'echo hi > hello.txt && cat hello.txt'","exit_code":null,"status":"in_progress"}}
{"type":"item.completed","item":{"id":"item_1","type":"command_execution","command":"…","aggregated_output":"hi\n","exit_code":0,"status":"completed"}}
{"type":"item.completed","item":{"id":"item_2","type":"agent_message","text":"Done — created hello.txt…"}}
{"type":"turn.completed","usage":{"input_tokens":24138,"output_tokens":102,"reasoning_output_tokens":64}}
```

### Event + item types seen
- top-level `type`: `thread.started`, `turn.started`, `item.started`, `item.completed`, `turn.completed`
- `item.type`: `agent_message`, `command_execution`, `error` (a deprecation warning came through as an `error` item — non-fatal), and `reasoning` (expected on harder tasks; not emitted by this trivial one)
- `command_execution` item fields: `id`, `command`, `aggregated_output`, `exit_code`, `status` (`in_progress`→`completed`)

## Raw Responses-API SSE → our daemon SSE (M2 parser target)
| Raw SSE event | Carries | → our SSE |
|---|---|---|
| `response.output_text.delta` | assistant token | `assistant_delta` |
| `response.reasoning_summary_text.delta` | reasoning token | `reasoning_delta` |
| `response.output_item.added` (type `function_call`) | tool name + call id | `tool_call` (begin) |
| `response.function_call_arguments.delta` | partial args JSON | buffer into call |
| `response.output_item.done` | finalized item | dispatch tool |
| `response.completed` | usage + stop | `turn_done` |
| `error` | failure | `error` |

## bash-agent SSE contract (daemon → browser)
`assistant_delta` · `reasoning_delta` · `tool_call` · `tool_awaiting_approval` · `tool_result` · `turn_done` · `error`

Behavior mapping (proven by the captures above):
- streamed text → `assistant_delta`; reasoning → `reasoning_delta`
- a command/tool starting (`item.started` / raw `function_call`) → `tool_call` (`run_bash`, args=command)
- live output → stream into the same tool card (`aggregated_output` / raw arg+output deltas)
- finished (`item.completed`, `exit_code`/`status`) → `tool_result`
- file write/patch → `tool_result` + renderable diff
- `turn.completed` / `response.completed` → `turn_done` (+ usage)

## Notes for M2
- The trivial task did file-writes via `bash -lc` redirection (one `command_execution`), not a dedicated patch event — so `run_bash` alone covers a lot. We still add `write_file`/`apply_patch` tools for clean diffs.
- A stray `error` item carried a **non-fatal** config deprecation warning. Lesson: treat `error` items as data; only `turn`-level failures abort.
- `usage` gives token accounting incl. `reasoning_output_tokens` — surface in the UI later.
