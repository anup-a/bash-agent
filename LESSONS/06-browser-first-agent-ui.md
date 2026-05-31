# Lesson 06 — A browser-first agent UI

> Built during Milestone 4. Daemon: `server.ts`, `sessions.ts`. Web: `useAgent.ts`, `components.tsx`, `App.tsx`.

## The concept
We have a working agent loop (M3). M4 puts it behind a **browser** instead of a terminal. The shape is the same one you'd use for any streaming chat product:

```
Browser ──POST /api/session──▶ daemon         (make a session + workdir)
Browser ──GET  /api/stream───▶ daemon (SSE)   (long-lived; receives events)
Browser ──POST /api/message──▶ daemon         (start a turn; returns 202 immediately)
            ◀── events stream back over the SSE channel, not the POST response ──
```

The key design choice: **the POST that starts a turn returns immediately (202).** All the actual output comes back over the **separate SSE stream**. This decouples "ask" from "receive," so multiple browser tabs can watch the same session, and a reload can reconnect to the stream.

## Server side (`sessions.ts` + `server.ts`)
- A **Session** owns a `workdir`, the conversation `history`, and a set of **subscribers** (open SSE connections). It's a tiny pub/sub.
- `/api/stream` sets `Content-Type: text/event-stream`, writes a first `session` event, then registers a subscriber that does `res.write('data: ' + JSON + '\n\n')` for every agent event. A 15s keep-alive comment stops proxies from closing an idle stream. On `req.close` we unsubscribe.
- `/api/message` validates, then **fire-and-forgets** `runTurn`, which drives `runAgentTurn` (the M3 loop) and `emit()`s each LoopEvent to every subscriber. One turn at a time per session (`busy` flag → 409).
- No framework — Node's `http` is enough for a localhost daemon. Fewer deps, clearer lesson.

## Client side (`useAgent.ts`)
- On mount: `POST /api/session`, then open `new EventSource('/api/stream?id=…')`.
- Every SSE message is folded into a `Message[]` by a **reducer** (`reduce(prev, ev)`):
  - `text`/`reasoning` deltas **append to the last assistant message** (this is the typewriter effect).
  - `tool_call` pushes a tool card; `tool_result` finds the matching card by `call_id` and attaches the result.
- This is the same streaming-merge pattern from production chat UIs: the network sends *deltas*, the UI keeps *accumulated state*.

## UI (`components.tsx`)
- **AssistantBubble** with a collapsible reasoning panel.
- **ToolCard**: a status dot (pending pulse / green / red), the command or path, and the output — or a **red/green diff** for `write_file`/`apply_patch` (rendered from the `before`/`after` the executor captured in M3, which is exactly why we captured them then).

## The gotchas
- **Two channels, matched by id.** The message POST and the event stream are different requests; everything is correlated by `session id` (and tool results by `call_id`). Get the ids wrong and events go nowhere.
- **SSE framing on the wire:** each event must end with a blank line (`\n\n`) or the browser won't dispatch it. (Mirror of Lesson 03, now on the *sending* side.)
- **CORS + proxy:** in dev, Vite proxies `/api` → `localhost:4400`, so the browser sees same-origin and `EventSource` just works. In prod the daemon serves the built files itself.
- **Reducer immutability:** React only re-renders on new references, so the reducer returns fresh arrays/objects — never mutates `prev`.

## Verified end-to-end (real run)
`POST /api/message "create greet.txt with hi, then cat it"` produced this SSE sequence to the browser:
`session → reasoning → tool_call run_bash → tool_result(hi) → text "Done. It printed hi." → turn_done`. The agent loop, the executor, and the streaming UI all talking — over HTTP, no CLI.

## Try this
- `pnpm dev` (daemon + web), open the app, ask it to "create fib.py and run it for n=10", watch the tool cards stream.
- Open the same URL in a second tab *before* sending — both tabs receive the stream (that's the pub/sub).

➡️ Next: **Milestone 5 — the approval gate + diffs + polish** (human-in-the-loop before dangerous actions).
