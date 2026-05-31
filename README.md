<h1 align="center">bash-agent</h1>

<p align="center">
  A <b>browser-first coding agent</b>, built from scratch on the <b>Codex Responses API</b>.<br/>
  Chat in your browser — it runs real <code>bash</code> and edits files on your machine, streaming live.<br/>
  Auth via your <b>ChatGPT/Codex subscription</b> (no API key). For people who don't like the CLI.
</p>

---

## Why
Most coding agents live in a terminal. `bash-agent` puts the same power behind a clean web UI, and it's **built from scratch** — its own agentic loop, tool protocol, streaming parser, and subscription-auth — not a wrapper around the `codex` CLI.

It's also a **learning project**: every build step ships a one-page lesson in [`LESSONS/`](./LESSONS) explaining the *why*.

## How it works
```
Browser (React/TS, SSE)  ⇅  Local daemon (Node/TS, :4400)
                              ├── auth        reuses ~/.codex/auth.json (+ refresh)
                              ├── codexClient POST chatgpt.com/backend-api/codex/responses
                              ├── agent       from-scratch tool-calling loop
                              └── executor    run_bash · read_file · write_file · apply_patch
```

## Status
🚧 Early build. See [`docs/plans/`](./docs/plans) for the design and implementation plan, and [`LESSONS/`](./LESSONS) for the learning track.

## Requirements
- Node 20+, pnpm
- The Codex CLI logged in once (`codex login`) so `~/.codex/auth.json` exists.

## Disclaimer
Personal-use project. It reuses your own Codex subscription token the same way existing open-source plugins do; the backend endpoint is unofficial and may change. Don't commit `auth.json` — it's a secret.
