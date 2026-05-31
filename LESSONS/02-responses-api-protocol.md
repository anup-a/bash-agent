# Lesson 02 — The Codex Responses API protocol

> Built during Milestone 2. Code: `packages/daemon/src/codexClient.ts`. Demo: `ask.ts`.

## The concept
The model lives behind one HTTP endpoint. To use it we need the right **URL**, **headers**, **body**, and to read a **streaming** response. Everything the CLI does, we now do ourselves.

## What we verified the hard way (live)
Calling `POST https://chatgpt.com/backend-api/codex/responses` with a ChatGPT-subscription token has three non-obvious requirements — each found by hitting a 400:

1. **Model name matters.** `gpt-5.1-codex`, `gpt-5-codex`, every `*-codex` name → *"not supported when using Codex with a ChatGPT account."* The accepted names are the plain ones: **`gpt-5.5`** (and `gpt-5.2`). Your `~/.codex/config.toml` told us the default (`model = "gpt-5.5"`).
2. **`instructions` is required.** Omit it → *"Instructions are required."* It's the system prompt. We always send one.
3. **Content must be typed parts.** `content: "hi"` is rejected; it must be `content: [{ type: "input_text", text: "hi" }]`. See `toWireInput()` — we keep a friendly string API internally and convert at the boundary.

Plus the constants from the reference impl: `store: false`, `stream: true`, and the headers (`chatgpt-account-id`, `OpenAI-Beta: responses=experimental`, `originator: codex_cli_rs`, `session_id`).

## Request shape
```jsonc
{
  "model": "gpt-5.5",
  "instructions": "You are bash-agent…",
  "input": [{ "type": "message", "role": "user",
              "content": [{ "type": "input_text", "text": "..." }] }],
  "tools": [],            // function defs go here in M3
  "tool_choice": "auto",
  "store": false,         // backend requires it
  "stream": true,         // SSE
  "reasoning": { "effort": "low" }   // none|low|medium|high — never "minimal"
}
```

## Streaming response
The body is **Server-Sent Events**. Many small `data: {json}` lines, each a typed event (`response.output_text.delta`, `response.reasoning_*`, `response.output_item.done`, `response.completed`), ending with `data: [DONE]`. Lesson 03 covers parsing; here the key idea is **the answer arrives incrementally**, so we map each event to a normalized `AgentEvent` and yield it as it comes — that's what makes the UI feel live.

## The gotcha
- **Unknown event types are normal.** The backend emits ~13 event types; we only care about a few. We pass the rest through as `{kind:"raw"}` and **log them** (`docs/raw-responses-events.log`) rather than crash. That log is how we discovered the real taxonomy.
- **This endpoint is unofficial.** Names/shape can change. We isolate every assumption in `codexClient.ts` so there's one place to fix.

## Why inject `fetch` + `auth`?
`streamResponses(req, { fetchFn, auth })` takes both as deps. Tests feed a fake `ReadableStream` Response and fake auth — so the whole streaming path is tested **offline** (see `codexClient.test.ts`). Real runs use the defaults.

## Try this
- Run `pnpm --filter @bash-agent/daemon exec tsx src/scripts/ask.ts "explain SSE in one line"` and watch tokens stream.
- Peek at `docs/raw-responses-events.log` to see the raw event firehose behind that one sentence.

➡️ Next: **Lesson 03 — parsing the SSE stream** (the `SseDecoder` that turns bytes into events).
