# Lesson 05 — Safe file ops & running bash

> Built during Milestone 3. Code: `packages/daemon/src/executor.ts`. Tests `test/executor.test.ts`.

## The concept
The executor is the agent's **hands** — four tools that actually touch the machine:
`run_bash`, `read_file`, `write_file`, `apply_patch`. Because an LLM decides the arguments, the executor must assume the input is **untrusted** and keep everything inside one **workdir sandbox**.

## The security boundary: `resolveInWorkdir`
Every file path the model gives us is run through one function before any I/O:
```
base   = resolve(workdir)
joined = isAbsolute(p) ? p : resolve(base, p)
rel    = relative(base, joined)
if rel starts with ".." or is absolute → THROW "path escapes workdir"
```
This blocks the classic attacks: `../../etc/passwd`, `/etc/passwd`, symlink-style escapes. Tested directly (`../secret`, `/etc/passwd`, and the legit `a/b.txt` and `.` cases). **One choke point** is the whole game — if every file tool goes through it, there's nowhere to forget the check.

> Note the honest limit: `run_bash` runs a real shell, which *can* `cd ..`. True isolation needs a container (a later milestone). For a personal local tool the workdir convention + a visible command log is the pragmatic level; we don't pretend otherwise.

## run_bash: spawning safely
- `spawn("/bin/bash", ["-lc", cmd], { cwd: workdir })` — args as an array (no shell-injection via our own glue), runs **in the sandbox dir**.
- **Timeout:** a `setTimeout` SIGKILLs a hung command (default 30s) so the agent can't wedge. Tested with `sleep 5` vs a 150ms timeout.
- **Capture + stream:** we accumulate stdout/stderr *and* expose an `onChunk` callback so the UI (M4) can show output live.
- **Exit code → error flag:** non-zero exit sets `isError`, but we still return the output so the model can react.
- **Output clamp:** results are capped (~16k chars) so a chatty command can't blow up the model's context window.

## write_file / apply_patch: edits the UI can render
Both capture `{ before, after }` (and `apply_patch` also the `diff`) in `meta`. That's not for the model — it's so the **browser can show a diff** and the approval gate (M5) has something to display. `write_file` also `mkdir -p`s parent dirs so the model doesn't have to.

## apply_patch: a tiny unified-diff applier
We implemented a minimal unified-diff applier (`applyUnifiedDiff`) rather than pull a dependency: parse `@@` hunk headers, copy context lines, drop `-` lines, insert `+` lines. It throws on shapes it doesn't support so the model can fall back to `write_file`. Writing it yourself makes the diff format concrete — and it's ~40 lines.

## The gotcha
- **Return errors, don't throw them.** Every tool returns `{ output, isError }`. A thrown exception would kill the loop; a returned error becomes *data the model can read and recover from*. Look at how `readFileTool` wraps a missing-file ENOENT into `{ isError: true }`.
- **`dispatchTool` is the one entry point** the loop uses; it coerces args and routes to the right tool, returning a uniform `ExecResult`. Unknown tool name → error result, never a crash.

## Try this
- Add a 5th tool (e.g. `list_dir`) — a def in `tools.ts`, a function in `executor.ts`, a case in `dispatchTool`, a test. Notice how the loop needs **zero** changes. That's the seam working.
- Try to make the agent escape the sandbox (`read ../../etc/hosts`) and watch the guard reject it.

➡️ Next: **Lesson 06 — the browser-first UI** (Milestone 4): wire this loop to a web app over SSE.
