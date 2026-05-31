/**
 * auth.ts — reuse the Codex subscription token.
 *
 * The Codex CLI writes its OAuth credentials to `$CODEX_HOME/auth.json`
 * (default `~/.codex/auth.json`). We read that file, decode the account id
 * from the access-token JWT, and refresh the token when it is near expiry.
 *
 * See LESSONS/01-oauth-token-reuse.md for the why.
 *
 * SECURITY: the contents of auth.json are secrets. Never log the raw tokens.
 */
import { readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

/** OAuth constants — from the public `openai/codex` client. */
export const CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann";
export const TOKEN_URL = "https://auth.openai.com/oauth/token";
/** JWT claim namespace that carries the ChatGPT account id. */
export const JWT_CLAIM_PATH = "https://api.openai.com/auth";
/** Refresh when the token expires within this many ms. */
export const REFRESH_SKEW_MS = 60_000;

export interface CodexAuth {
  /** access token (JWT) */
  access: string;
  /** refresh token */
  refresh: string;
  /** absolute expiry, epoch ms */
  expires: number;
}

export interface AuthJwtClaims {
  [JWT_CLAIM_PATH]?: { chatgpt_account_id?: string };
}

/** Resolve the path to auth.json, honoring $CODEX_HOME. */
export function authFilePath(env: NodeJS.ProcessEnv = process.env): string {
  const home = env.CODEX_HOME ?? join(homedir(), ".codex");
  return join(home, "auth.json");
}

/**
 * Parse the raw auth.json contents into a CodexAuth.
 * The on-disk shape from the Codex CLI nests tokens under `tokens`:
 *   { tokens: { access_token, refresh_token }, last_refresh, OPENAI_API_KEY? }
 * but some tools store a flat { access, refresh, expires }. Support both.
 */
export function parseAuthJson(raw: string): CodexAuth {
  const json = JSON.parse(raw) as Record<string, unknown>;

  // Flat shape (our own / opencode-style)
  if (typeof json.access === "string" && typeof json.refresh === "string") {
    return {
      access: json.access,
      refresh: json.refresh,
      expires: typeof json.expires === "number" ? json.expires : 0,
    };
  }

  // Codex CLI shape: { tokens: { access_token, refresh_token }, last_refresh }
  const tokens = json.tokens as Record<string, unknown> | undefined;
  if (tokens && typeof tokens.access_token === "string") {
    const access = tokens.access_token;
    const refresh =
      typeof tokens.refresh_token === "string" ? tokens.refresh_token : "";
    // Codex stores last_refresh (ISO); expiry is encoded in the JWT itself.
    const expires = jwtExpiryMs(access) ?? 0;
    return { access, refresh, expires };
  }

  throw new Error("auth.json: unrecognized shape (no access/tokens found)");
}

/** Base64url-decode and JSON-parse a JWT payload. Returns {} on failure. */
export function decodeJwt<T = AuthJwtClaims>(token: string): T {
  const parts = token.split(".");
  if (parts.length < 2 || !parts[1]) return {} as T;
  try {
    const payload = Buffer.from(parts[1], "base64url").toString("utf8");
    return JSON.parse(payload) as T;
  } catch {
    return {} as T;
  }
}

/** Pull the ChatGPT account id out of the access token. */
export function accountIdFromToken(access: string): string | undefined {
  const claims = decodeJwt(access);
  return claims[JWT_CLAIM_PATH]?.chatgpt_account_id;
}

/** Expiry (epoch ms) from the JWT `exp` claim, if present. */
export function jwtExpiryMs(token: string): number | undefined {
  const claims = decodeJwt<{ exp?: number }>(token);
  return typeof claims.exp === "number" ? claims.exp * 1000 : undefined;
}

/** True if the token is missing or expires within REFRESH_SKEW_MS. */
export function shouldRefresh(
  auth: CodexAuth,
  now: number = Date.now(),
): boolean {
  if (!auth.access || !auth.refresh) return true;
  return auth.expires - now <= REFRESH_SKEW_MS;
}

/** Result of a refresh attempt. */
export type RefreshResult =
  | { type: "ok"; auth: CodexAuth }
  | { type: "failed"; status: number; body: string };

/**
 * Exchange the refresh token for a fresh access token.
 * `fetchFn` is injected so it can be tested without network.
 */
export async function refreshToken(
  refresh: string,
  fetchFn: typeof fetch = fetch,
  now: number = Date.now(),
): Promise<RefreshResult> {
  const res = await fetchFn(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      grant_type: "refresh_token",
      refresh_token: refresh,
      client_id: CLIENT_ID,
    }),
  });

  const body = await res.text();
  if (!res.ok) return { type: "failed", status: res.status, body };

  let json: {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  try {
    json = JSON.parse(body);
  } catch {
    return { type: "failed", status: res.status, body };
  }

  if (!json.access_token) {
    return { type: "failed", status: res.status, body };
  }

  return {
    type: "ok",
    auth: {
      access: json.access_token,
      refresh: json.refresh_token ?? refresh,
      expires:
        typeof json.expires_in === "number"
          ? now + json.expires_in * 1000
          : (jwtExpiryMs(json.access_token) ?? 0),
    },
  };
}

/** Read + parse auth.json from disk. */
export async function loadAuth(
  path: string = authFilePath(),
): Promise<CodexAuth> {
  const raw = await readFile(path, "utf8");
  return parseAuthJson(raw);
}

/** Persist auth back to disk in the flat shape. */
export async function saveAuth(
  auth: CodexAuth,
  path: string = authFilePath(),
): Promise<void> {
  await writeFile(path, JSON.stringify(auth, null, 2), { mode: 0o600 });
}

/**
 * Get a valid access token + account id, refreshing + persisting if needed.
 * This is the function the rest of the daemon calls.
 */
export async function getValidAuth(
  path: string = authFilePath(),
  fetchFn: typeof fetch = fetch,
): Promise<{ access: string; accountId: string; auth: CodexAuth }> {
  let auth = await loadAuth(path);

  if (shouldRefresh(auth)) {
    const result = await refreshToken(auth.refresh, fetchFn);
    if (result.type === "failed") {
      throw new Error(
        `token refresh failed (status ${result.status}); run \`codex login\``,
      );
    }
    auth = result.auth;
    await saveAuth(auth, path);
  }

  const accountId = accountIdFromToken(auth.access);
  if (!accountId) {
    throw new Error("could not read chatgpt_account_id from access token");
  }
  return { access: auth.access, accountId, auth };
}
