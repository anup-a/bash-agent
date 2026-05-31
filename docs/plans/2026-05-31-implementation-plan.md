# bash-agent — Implementation Plan

> Ordered, test-first tasks. Each milestone is independently runnable and ships a lesson. Design: [./2026-05-31-bash-agent-design.md](./2026-05-31-bash-agent-design.md).

## Conventions
- TypeScript everywhere. pnpm workspace (`packages/daemon`, `packages/web`).
- TDD on logic-heavy units (auth, SSE parse, path guard, loop stop). Manual demo for UI.
- Write the paired `LESSONS/NN` *as* each milestone is built.
- Never log/commit tokens.

## M0 — Project setup
- [ ] pnpm workspace; root `package.json`, `tsconfig` base.
- [ ] `packages/daemon` (tsx + vitest), `packages/web` (Vite + React + Tailwind).
- [ ] One-command dev script (`pnpm dev` runs daemon + web).
- [ ] Commit skeleton.

## M1 — Auth proves out  → LESSON 01
- [ ] `auth.ts`: locate `$CODEX_HOME`/`~/.codex/auth.json`, parse `{access,refresh,expires}`.
- [ ] Decode JWT `access` → `chatgpt_account_id` (claim `https://api.openai.com/auth`).
- [ ] `shouldRefresh(auth)` (expired/near-expiry) + `refresh()` (POST auth.openai.com/oauth/token, client_id app_EMoamEEZ73f0CkXaXp7hrann), write back.
- [ ] **Tests:** expiry boundary, refresh success/failure, malformed file.
- [ ] `whoami` script: prints masked token + account id + expiry. **Demo.**

## M2 — One model call  → LESSON 02, 03
- [ ] `codexClient.ts`: POST `chatgpt.com/backend-api/codex/responses` with verified headers, `store:false`, stream SSE.
- [ ] `sseParse.ts`: parse event stream → typed events (text delta, reasoning delta, function_call, done).
- [ ] **Capture a real `codex exec` stream first** to confirm event taxonomy.
- [ ] **Tests:** SSE chunk parsing (partial lines, multi-event), header builder.
- [ ] Script: ask a plain question, stream the answer to terminal. **Demo.**

## M3 — Tool loop (headless)  → LESSON 04, 05
- [ ] `executor.ts`: `run_bash`, `read_file`, `write_file`, `apply_patch`; workdir sandbox + path-escape guard; bash timeout + exit code.
- [ ] `agent.ts`: the loop — send tools, on function_call → execute → append function_call_output → repeat until final.
- [ ] **Tests:** path guard rejects `../` escapes; loop stop condition; apply_patch on a sample diff.
- [ ] Script: "create hello.py and run it" completes end-to-end in the daemon. **Demo.**

## M4 — Browser UI  → LESSON 06
- [ ] `server.ts`: `POST /api/session`, `POST /api/message`, `GET /api/stream` (SSE fan-out).
- [ ] Web: ChatStream (Markdown + collapsible reasoning), ActivityLog (tool cards, live bash stdout, diffs).
- [ ] Wire turn flow over SSE; reconnect handling.
- [ ] Demo: run a task fully from the browser. **Demo + GIF.**

## M5 — Approval gate + polish
- [ ] `tool_awaiting_approval` + `POST /api/approve`; ApprovalBar in UI.
- [ ] Diff rendering for file ops; error states.
- [ ] README demo GIF; tighten lessons; final pass.

## Risks to retire early
- Confirm current accepted **model id** (gpt-5.1-codex family) in M2.
- Confirm **SSE event names** by capturing a real stream before coding the parser.
- Keep tools to 4; no multi-user/cloud in v1.
