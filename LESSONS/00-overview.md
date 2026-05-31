# Lesson 00 — What is a coding agent, really?

> The learning track. Each lesson: **concept → how Codex/agents do it → our implementation → gotcha → try-this.** Read in order as the code grows.

## The mental model
An "agent" sounds mystical. It isn't. At its core it's a **loop around a chat model**:

```
1. Send the model: the conversation + a list of tools it may call.
2. The model replies with either:
     (a) a final answer  → done, or
     (b) a tool call      → "run_bash('ls')"
3. If a tool call: WE execute it, append the result to the conversation, go to 1.
```

That's it. The "intelligence" is the model deciding *which* tool to call and *when to stop*. Everything else — running the command, reading the file, streaming output — is plain engineering **we** own. Building it from scratch demystifies every coding agent you've used.

## How Codex / Claude Code / Cursor do it
Same loop. They differ in: the tool set (bash, file edit, search, browser…), how they sandbox execution, how they show progress, and how they manage the growing conversation (context). The model + the loop is the constant.

## What we're building
A from-scratch version of that loop, where:
- the **model** is reached via the Codex Responses API using your subscription token (Lesson 01–02),
- the **stream** is parsed by us (Lesson 03),
- the **loop** is ours (Lesson 04),
- the **tools** (bash + file ops) are ours, sandboxed (Lesson 05),
- and the whole thing is driven from a **browser** (Lesson 06).

## The gotcha to internalize early
The model **cannot do anything itself** — it only emits *text* and *tool-call requests*. Every real side effect (a file written, a command run) happens in **our** code. Security, correctness, and stop conditions are our responsibility, not the model's. Keep that boundary sharp.

## Try this (before writing code)
Open the `codex` CLI and run a small task. Watch what it does: it proposes a command, runs it, reads the result, proposes the next. You're watching the loop above. That's what we're going to rebuild.

➡️ Next: **Lesson 01 — reusing your subscription's OAuth token** (built during Milestone 1).
