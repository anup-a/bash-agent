# bash-agent — Design Doc

> A **browser-first coding agent** built **from scratch** on the **Codex Responses API**, authenticated with your **ChatGPT/Codex subscription** (no API key). For people who don't like the CLI. Dual goal: a real daily-driver tool **and** a portfolio showcase — with a **lessons track** so the build doubles as learning.
> Author: Anup Aglawe · Drafted: 2026-05-31 · Status: design approved, ready to plan implementation.

---

## 1. Concept

Open a web UI (no terminal). Chat with an agent that runs **real bash** and **reads/edits files** in a working directory on your machine, streaming everything live. The agent loop, tool protocol, streaming parse, and auth are **all ours** — the only external dependency is the Codex Responses endpoint and the token your `codex login` already wrote.

**Not** a wrapper around the `codex` CLI. The CLI is a *behavioral reference only* (event shapes, the apply_patch format).

**Dual goal:** useful tool + "I built an agent from scratch, reusing subscription auth" showcase for OpenAI/Anthropic applications. Every build step ships a one-page lesson.

## 2. Architecture

```
Browser (React/TS, Vite, Tailwind, SSE)
        ⇅  localhost:4400
Daemon (Node + TypeScript)
   ├── auth        reads + refreshes ~/.codex/auth.json
   ├── codexClient POST chatgpt.com/backend-api/codex/responses (SSE)
   ├── agent       the from-scratch tool-calling loop
   ├── executor    run_bash / read_file / write_file / apply_patch
   └── server/sse  HTTP + SSE fan-out to the browser
```
Single machine, single user. Workdir = sandbox boundary.

## 3. Codex auth (verified from `opencode-openai-codex-auth`)

- **Token source:** `~/.codex/auth.json` (`$CODEX_HOME`) → `{ access, refresh, expires }`.
- **Account id:** decode JWT `access` → claim `https://api.openai.com/auth` → `chatgpt_account_id` (required).
- **Endpoint:** `POST https://chatgpt.com/backend-api/codex/responses` (ChatGPT backend, not api.openai.com).
- **Headers:**
  - `Authorization: Bearer <access>`
  - `chatgpt-account-id: <accountId>`
  - `OpenAI-Beta: responses=experimental`
  - `originator: codex_cli_rs`
  - `session_id` / `conversation_id` per session; `accept: text/event-stream`
- **Body quirks:** `store: false` (required); reasoning effort `none|low|medium|high` (no `minimal`); strip non-Responses-spec fields.
- **Refresh:** on expiry or 401 → `POST https://auth.openai.com/oauth/token`, `grant_type=refresh_token`, `client_id=app_EMoamEEZ73f0CkXaXp7hrann`; write tokens back to `auth.json`.
- **Security:** treat `auth.json` as a secret. Never log/commit tokens.

## 4. Agent loop (from scratch)

```
loop:
  POST /codex/responses  (input + tool defs, stream SSE, store:false)
  ← assistant text delta   → browser (typewriter)
  ← reasoning delta        → "thinking" panel
  ← function_call(name,args)→ executor runs → append function_call_output
  until: final message with no tool calls
```

**Tools (Responses function schema):**
- `run_bash(cmd, cwd?)` — spawn in workdir, stream stdout/stderr, timeout, exit code
- `read_file(path)` / `write_file(path, content)` — workdir-scoped, path-escape guarded
- `apply_patch(unified_diff)` — apply + emit a renderable diff

Keep the tool set tiny: easier to reason about, better demo, safer.

## 5. Browser UI & data flow

**Daemon HTTP:** `GET /` · `POST /api/session` · `POST /api/message` · `GET /api/stream` (SSE) · `POST /api/approve`

**SSE events:** `assistant_delta` · `reasoning_delta` · `tool_call` · `tool_awaiting_approval` · `tool_result` · `turn_done` · `error`

**Panels:** Chat stream (Markdown + collapsible reasoning) · Activity log (tool cards: bash w/ live stdout, file ops w/ **diff view**, status) · Approval bar (human-in-the-loop) · workdir indicator.

**One turn:**
```
type → POST /api/message → daemon appends → Responses API (stream)
  ↓ deltas → SSE → chat
  ↓ function_call → (gate? await /api/approve) → executor → tool_result SSE → activity card
  ↓ loop → turn_done
```
Same shape as proven Trip-Chat work (SSE, streamed reasoning, tool-call surfacing).

## 6. Repo layout

```
bash-agent/
├── README.md
├── LESSONS/  00-overview … 06-browser-first-agent-ui
├── packages/
│   ├── daemon/  src/{auth,codexClient,agent,executor,server,sse}.ts
│   └── web/     src/{App,ChatStream,ActivityLog,ApprovalBar}.tsx
└── docs/plans/
```
Stack: Node+TS daemon · React+Vite+Tailwind UI · pnpm · Vitest. One-command run.

## 7. Lessons curriculum (the learning track)

Each ~1 page: **concept → how Codex/agents do it → our implementation → gotcha → try-this.** Written as we build that piece.

| Lesson | Topic | Built during |
|---|---|---|
| 00 | Overview / mental model of an agent | start |
| 01 | OAuth token reuse — subscription vs API key, refresh, JWT claims | M1 |
| 02 | Responses API protocol — request/response, SSE events, store:false, reasoning | M2 |
| 03 | Streaming SSE parsing — reading the model's event stream | M2 |
| 04 | The agentic loop — tool-calling cycle, convo state, stop condition | M3 |
| 05 | Safe file ops & bash — sandboxing, path guards, apply_patch | M3 |
| 06 | Browser-first agent UI — SSE fan-out, reconnect, rendering tool activity | M4 |

## 8. Milestones (each demoable + a lesson)

1. **Auth proves out** — read auth.json, decode account id, refresh on expiry; `whoami` prints live token. → L01
2. **One model call** — POST /codex/responses, stream a plain answer to terminal. → L02, L03
3. **Tool loop (headless)** — add run_bash + file tools; agent completes a real task in the daemon, no UI. → L04, L05
4. **Browser UI** — chat + streaming + activity log over SSE. → L06
5. **Approval gate + diffs + polish** — human-in-the-loop, diff rendering, README + demo GIF.

## 9. Testing / verification

TDD where it counts (Vitest): token expiry/refresh, SSE parsing, path-escape guard, loop stop condition. Manual demo for UI. Each milestone independently runnable.

## 10. Risks / open questions

- **Endpoint stability** — `chatgpt.com/backend-api/codex/responses` is unofficial; may change. Mitigate: isolate in `codexClient`, pin behavior to the reference plugin, document it's best-effort.
- **ToS** — reusing the subscription token for a personal tool mirrors what existing OSS plugins do; keep it personal-use, don't resell. Note this in README.
- **Model name / reasoning params** — confirm current model id the backend accepts (`gpt-5.1-codex` family per reference).
- **Exact SSE event taxonomy** — capture a real `codex exec` stream once to confirm event names before M2.
- **Scope creep** — keep tools to 4; no multi-user/cloud in v1.

## 11. Next steps
1. Create isolated git worktree + repo skeleton.
2. Write the implementation plan (superpowers:writing-plans).
3. Build M1 (auth) test-first; write LESSON 01 alongside.
