# Codex `exec --experimental-json` event taxonomy

> Captured 2026-05-31 from `codex exec --experimental-json`. Source of truth for the M2 parser.

Total events: 0

## Event types seen

## One example per type (values truncated)


---

## Tool-using run (`codex-stream-tool.jsonl`)

### Event types

### `item_type` values

### Example tool items (truncated)

---

## Mapping to bash-agent SSE events (for the daemon)

| Codex event | item_type | → our SSE event |
|---|---|---|
| item.completed | reasoning | `reasoning_delta` |
| item.completed | assistant_message | `assistant_delta` |
| item.started/completed | command_execution | `tool_call` / `tool_result` (run_bash) |
| item.completed | file_change | `tool_result` (write/apply_patch, render diff) |
| turn.completed | — | `turn_done` (+usage) |
