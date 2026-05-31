# Lesson 04 — The agentic loop

> Built during Milestone 3. Code: `packages/daemon/src/agent.ts`, `tools.ts`. Tests `test/agent.test.ts`. Demo: `agent-run.ts`.

## The concept
An agent = **a loop around the model where the model can call tools.** This is the heart of bash-agent, and it's smaller than people expect:

```
input = history + user message
loop (capped at maxIterations):
    stream the model with (input + tool definitions)
    collect: streamed text, reasoning, and any tool_calls
    if no tool_calls:           → the model is done; emit turn_done; STOP
    else for each tool_call:
        execute it (executor)
        append the result to `input`
    loop again  (model now sees the tool outputs)
```

The model never touches your machine. It only **emits text or a tool-call request**; our code runs the tool and hands back the result. The model decides *what* and *when*; we decide *how* and enforce *safety*.

## What we feed the model
- **tools** — the four function schemas in `tools.ts` (`run_bash`, `read_file`, `write_file`, `apply_patch`). The model picks from these.
- **instructions** — a short system prompt telling it to take actions and summarize.
- **input** — the growing conversation. Each round we append the tool *output* (as a `function_call_output` item keyed by `call_id`) so the next model call can see what happened.

## The conversation grows — that's the loop's memory
Iteration 1 the model says "run `ls`". We run it, append the output. Iteration 2 the model *sees that output* and decides the next step (or finishes). The `call_id` links a result to the call that produced it. This is the entire mechanism behind "the agent remembers what it just did."

## Two safety rails
1. **`maxIterations` (default 12).** A confused model could request tools forever. The cap turns an infinite loop into a clean error. Tested explicitly.
2. **Stop condition = "no tool calls."** Simple and robust: the moment the model answers with only text, we're done. (Tested.)

## Streaming while looping
`runAgentTurn` is an **async generator**: it `yield`s `text`/`reasoning`/`tool_call`/`tool_result`/`turn_done`/`error` as they happen, so a UI can render live. The caller (CLI script now, the server in M4) just consumes the generator. Note the subtlety: text/reasoning are *forwarded immediately*, but tool_calls are also *collected* so we can act on them after the model's stream for that iteration ends.

## The gotcha
- **Echo the call back, not just the result.** *Real bug we hit:* appending only the `function_call_output` made the backend 400 — *"No tool call found for function call output with call_id …"*. The Responses API matches a result to its call by `call_id`, so you must append **both** the model's `function_call` item **and** the `function_call_output`, in that order. (See the two `input.push(...)` calls.)
- **Tool arguments arrive as a JSON *string*** (`'{"cmd":"ls"}'`), not an object. We `JSON.parse` defensively (`safeParseArgs` returns `{}` on garbage) — a malformed argument string shouldn't crash the loop.
- **A tool error is data, not a crash.** If `run_bash` exits non-zero, we still feed the output back; the model can read the error and try again. Only a *backend* error aborts the turn.
- **Dependency injection again:** `runAgentTurn(text, history, { streamFn, dispatch })`. Tests pass a *scripted* model stream and a *fake* executor, so the entire loop — multi-iteration, tool-arg parsing, the iteration cap — is tested with **no network and no real shell**.

## Try this
- `pnpm --filter @bash-agent/daemon exec tsx src/scripts/agent-run.ts "create a fib.py, run it for n=10"` and watch the tool calls.
- Lower `maxIterations` to 1 and give it a multi-step task — see the loop-guard error fire.

➡️ Next: **Lesson 05 — safe file ops & bash** (the executor and its sandbox).
