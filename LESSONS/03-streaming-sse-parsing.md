# Lesson 03 — Parsing a streaming SSE response

> Built during Milestone 2. Code: `packages/daemon/src/sseParse.ts`, tests `test/sseParse.test.ts`.

## The concept
The model's answer arrives as **Server-Sent Events** — a long-lived HTTP response whose body is text that trickles in over time. We can't `await res.json()`; we have to read the body **as a stream** and parse events as bytes arrive.

## SSE framing (the actual spec)
A stream is UTF-8 text, line by line:
- `field: value` — leading space after the colon is stripped (so `data: x` → `x`).
- The fields we use: `data:` (payload) and `event:` (type). Multiple `data:` lines in one event join with `\n`.
- A **blank line dispatches** the accumulated event.
- Lines starting with `:` are comments / keep-alives — ignore.

The backend sends one JSON object per event in the `data:` line, with the real type inside the JSON (`{"type":"response.output_text.delta",...}`).

## The gotcha that bites everyone: chunk boundaries
A network read gives you an **arbitrary slice of bytes**, not a clean line. One `data:` event might be split across two reads (`"data: hel"` then `"llo\n\n"`), or a `\r\n` can straddle a boundary. If you parse each chunk independently you corrupt events.

The fix is a **stateful decoder** that keeps a buffer:
```
push(chunk):
  buffer += chunk
  normalize CRLF/CR → LF
  while buffer has a complete line (up to \n):
     take the line, handle it (data/event/blank)
  keep the trailing partial in the buffer
flush(): emit any leftover at stream end
```
That's `SseDecoder`. It's pure (string in, events out) so it's trivially unit-testable — our tests feed deliberately nasty splits (mid-line, between data and the blank line, inside a CRLF) and assert the events reassemble correctly.

## How it plugs in
In `streamResponses`:
```
reader = res.body.getReader()           // a ReadableStream of Uint8Array
TextDecoder to turn bytes → string
for each chunk: decoder.push(chunk) → events → JSON.parse → mapRawEvent → yield
decoder.flush() at the end
```
`TextDecoder({stream:true})` matters too: a multi-byte UTF-8 character can also split across reads; streaming mode buffers the partial bytes.

## Why separate `SseDecoder` from `codexClient`?
Single responsibility: `SseDecoder` knows **SSE framing** and nothing about Codex. `codexClient` knows **Codex events** and nothing about byte streams. You can test and reuse each alone. (If we ever talk to a different SSE API, the decoder is unchanged.)

## Try this
- In `test/sseParse.test.ts`, add a test that splits an event into 3 single-character chunks and assert it still parses. (It will — that's the point.)
- Break it on purpose: make `push` parse only the current chunk (no buffer) and watch the chunk-boundary tests fail.

➡️ Next: **Lesson 04 — the agentic loop** (Milestone 3): give the model tools and let it act.
