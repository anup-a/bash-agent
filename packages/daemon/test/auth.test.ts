import { describe, it, expect } from "vitest";
import {
  parseAuthJson,
  decodeJwt,
  accountIdFromToken,
  jwtExpiryMs,
  shouldRefresh,
  refreshToken,
  authFilePath,
  REFRESH_SKEW_MS,
  JWT_CLAIM_PATH,
  type CodexAuth,
} from "../src/auth.js";

/** Build a fake unsigned JWT with the given payload (header.payload.sig). */
function makeJwt(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) =>
    Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "none" })}.${b64(payload)}.sig`;
}

const NOW = 1_000_000_000_000;

describe("authFilePath", () => {
  it("honors $CODEX_HOME", () => {
    expect(authFilePath({ CODEX_HOME: "/tmp/cx" })).toBe("/tmp/cx/auth.json");
  });
  it("defaults to ~/.codex when unset", () => {
    expect(authFilePath({})).toMatch(/\.codex\/auth\.json$/);
  });
});

describe("decodeJwt", () => {
  it("decodes a valid payload", () => {
    const t = makeJwt({ hello: "world" });
    expect(decodeJwt<{ hello: string }>(t).hello).toBe("world");
  });
  it("returns {} on garbage", () => {
    expect(decodeJwt("not-a-jwt")).toEqual({});
    expect(decodeJwt("")).toEqual({});
  });
});

describe("accountIdFromToken", () => {
  it("extracts chatgpt_account_id from the claim namespace", () => {
    const t = makeJwt({ [JWT_CLAIM_PATH]: { chatgpt_account_id: "acc-123" } });
    expect(accountIdFromToken(t)).toBe("acc-123");
  });
  it("is undefined when missing", () => {
    expect(accountIdFromToken(makeJwt({}))).toBeUndefined();
  });
});

describe("jwtExpiryMs", () => {
  it("converts exp seconds to ms", () => {
    expect(jwtExpiryMs(makeJwt({ exp: 1700 }))).toBe(1_700_000);
  });
  it("undefined when no exp", () => {
    expect(jwtExpiryMs(makeJwt({}))).toBeUndefined();
  });
});

describe("parseAuthJson", () => {
  it("parses the flat shape", () => {
    const raw = JSON.stringify({ access: "a", refresh: "r", expires: 42 });
    expect(parseAuthJson(raw)).toEqual({ access: "a", refresh: "r", expires: 42 });
  });
  it("parses the Codex CLI nested shape and derives expiry from the JWT", () => {
    const access = makeJwt({ exp: 2000 });
    const raw = JSON.stringify({
      tokens: { access_token: access, refresh_token: "r2" },
      last_refresh: "2026-01-01T00:00:00Z",
    });
    const parsed = parseAuthJson(raw);
    expect(parsed.access).toBe(access);
    expect(parsed.refresh).toBe("r2");
    expect(parsed.expires).toBe(2_000_000);
  });
  it("throws on an unrecognized shape", () => {
    expect(() => parseAuthJson(JSON.stringify({ foo: 1 }))).toThrow();
  });
});

describe("shouldRefresh", () => {
  const base: CodexAuth = { access: "a", refresh: "r", expires: NOW + 10 * 60_000 };
  it("false for a comfortably-valid token", () => {
    expect(shouldRefresh(base, NOW)).toBe(false);
  });
  it("true within the skew window", () => {
    expect(shouldRefresh({ ...base, expires: NOW + REFRESH_SKEW_MS - 1 }, NOW)).toBe(true);
  });
  it("true when already expired", () => {
    expect(shouldRefresh({ ...base, expires: NOW - 1 }, NOW)).toBe(true);
  });
  it("true when tokens are missing", () => {
    expect(shouldRefresh({ access: "", refresh: "", expires: NOW + 1e9 }, NOW)).toBe(true);
  });
});

describe("refreshToken", () => {
  it("returns ok with new tokens on success", async () => {
    const fakeFetch = (async () =>
      new Response(
        JSON.stringify({ access_token: "newA", refresh_token: "newR", expires_in: 3600 }),
        { status: 200 },
      )) as unknown as typeof fetch;
    const res = await refreshToken("oldR", fakeFetch, NOW);
    expect(res.type).toBe("ok");
    if (res.type === "ok") {
      expect(res.auth.access).toBe("newA");
      expect(res.auth.refresh).toBe("newR");
      expect(res.auth.expires).toBe(NOW + 3600 * 1000);
    }
  });
  it("keeps the old refresh token if the server omits one", async () => {
    const fakeFetch = (async () =>
      new Response(JSON.stringify({ access_token: "newA", expires_in: 60 }), {
        status: 200,
      })) as unknown as typeof fetch;
    const res = await refreshToken("oldR", fakeFetch, NOW);
    expect(res.type === "ok" && res.auth.refresh).toBe("oldR");
  });
  it("returns failed on a non-200", async () => {
    const fakeFetch = (async () =>
      new Response("nope", { status: 401 })) as unknown as typeof fetch;
    const res = await refreshToken("oldR", fakeFetch, NOW);
    expect(res.type).toBe("failed");
    if (res.type === "failed") expect(res.status).toBe(401);
  });
});
