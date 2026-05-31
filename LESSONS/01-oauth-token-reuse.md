# Lesson 01 — Reusing your subscription's OAuth token

> Built during Milestone 1. Code: `packages/daemon/src/auth.ts`, tests `test/auth.test.ts`.

## The concept
There are **two ways** to call OpenAI's models:
1. **API key** (`sk-…`) — billed per token against a Platform account. Simple bearer header.
2. **ChatGPT/Codex subscription** — you pay a flat monthly fee; access is granted by an **OAuth access token**, not an API key.

We want #2: use the subscription you already pay for, with **zero extra cost** and no API key. The Codex CLI already did the hard part (the browser login) and cached the result. We just **reuse** it.

## How Codex stores it
After `codex login`, credentials live in `~/.codex/auth.json` (`$CODEX_HOME`). Two shapes exist in the wild:
- Codex CLI: `{ tokens: { access_token, refresh_token }, last_refresh }`
- opencode-style: `{ access, refresh, expires }`

`parseAuthJson` handles both. The **access token is a JWT** — decode its payload (base64url) and you get claims, including the all-important `chatgpt_account_id` under the namespace `https://api.openai.com/auth`. That account id becomes a request header later (Lesson 02).

## Token lifecycle
Access tokens expire (hours). The JWT's `exp` claim tells us when. When we're within ~60s of expiry (or already past), we **refresh**:
```
POST https://auth.openai.com/oauth/token
{ grant_type: "refresh_token", refresh_token, client_id: app_EMoamEEZ73f0CkXaXp7hrann }
→ { access_token, refresh_token?, expires_in }
```
…then write the new tokens back to disk so the next run is fast. `getValidAuth()` ties it together: load → refresh-if-needed → return access + accountId.

## The gotcha
- **`auth.json` is a secret.** Anyone with the access/refresh token can act as you. Never log it raw (we mask to `abc123…wxyz`), never commit it (it's in `.gitignore`), never paste it.
- **Decode ≠ verify.** We base64-decode the JWT to *read* claims; we don't verify its signature (the server does that). Don't trust a JWT you didn't get from a trusted source.
- The `client_id` is a public constant from the official client — it's not a secret, it just identifies "the Codex app".

## Why inject `fetch`?
`refreshToken(refresh, fetchFn = fetch)` takes the fetch function as an argument. That's **dependency injection** — in tests we pass a fake that returns a canned `Response`, so we test refresh logic with **no network**. See the test file: success, missing-refresh-token, and 401 cases, all offline.

## Try this
1. Run `pnpm --filter @bash-agent/daemon whoami` — see your masked token + account id + expiry.
2. Open `~/.codex/auth.json` (carefully) and confirm the shape matches one of the two we parse.
3. Paste your access token's middle segment into jwt.io (or `Buffer.from(seg,'base64url')`) and find `chatgpt_account_id` yourself.

➡️ Next: **Lesson 02 — the Responses API protocol** (Milestone 2): how we turn this token into a streamed model call.
