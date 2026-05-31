import { describe, it, expect } from "vitest";
import {
  buildHeaders,
  buildBody,
  mapRawEvent,
  streamResponses,
  toWireInput,
  CODEX_RESPONSES_URL,
  DEFAULT_MODEL,
  type AgentEvent,
} from "../src/codexClient.js";

describe("toWireInput", () => {
  it("wraps message content in a typed input_text part", () => {
    expect(toWireInput([{ type: "message", role: "user", content: "hi" }])).toEqual([
      { type: "message", role: "user", content: [{ type: "input_text", text: "hi" }] },
    ]);
  });
  it("passes function_call_output through unchanged", () => {
    const item = { type: "function_call_output" as const, call_id: "c1", output: "ok" };
    expect(toWireInput([item])).toEqual([item]);
  });
});

describe("buildHeaders", () => {
  const h = buildHeaders("ACCESS", "acc-1", "sess-1");
  it("sets the bearer token", () => {
    expect(h.get("Authorization")).toBe("Bearer ACCESS");
  });
  it("sets the chatgpt account id + codex headers", () => {
    expect(h.get("chatgpt-account-id")).toBe("acc-1");
    expect(h.get("OpenAI-Beta")).toBe("responses=experimental");
    expect(h.get("originator")).toBe("codex_cli_rs");
    expect(h.get("session_id")).toBe("sess-1");
    expect(h.get("Accept")).toBe("text/event-stream");
  });
});

describe("buildBody", () => {
  it("defaults model, forces store:false + stream:true, wraps input, sends instructions", () => {
    const b = buildBody({ input: [{ type: "message", role: "user", content: "hi" }] });
    expect(b.model).toBe(DEFAULT_MODEL);
    expect(b.store).toBe(false);
    expect(b.stream).toBe(true);
    expect(b.tools).toEqual([]);
    expect(typeof b.instructions).toBe("string");
    expect((b.instructions as string).length).toBeGreaterThan(0);
    expect(b.input).toEqual([
      { type: "message", role: "user", content: [{ type: "input_text", text: "hi" }] },
    ]);
  });
  it("includes reasoning effort only when set, never 'minimal'", () => {
    const b = buildBody({ input: [], reasoningEffort: "low" });
    expect(b.reasoning).toEqual({ effort: "low" });
    const b2 = buildBody({ input: [] });
    expect(b2.reasoning).toBeUndefined();
  });
});

describe("mapRawEvent", () => {
  it("maps text deltas", () => {
    expect(mapRawEvent({ type: "response.output_text.delta", delta: "Hi" })).toEqual({
      kind: "text",
      delta: "Hi",
    });
  });
  it("maps reasoning deltas", () => {
    expect(mapRawEvent({ type: "response.reasoning_text.delta", delta: "hmm" })).toEqual({
      kind: "reasoning",
      delta: "hmm",
    });
  });
  it("maps a finished function_call item to a tool_call", () => {
    const ev = mapRawEvent({
      type: "response.output_item.done",
      item: { type: "function_call", name: "run_bash", call_id: "c1", arguments: '{"cmd":"ls"}' },
    });
    expect(ev).toEqual({ kind: "tool_call", callId: "c1", name: "run_bash", arguments: '{"cmd":"ls"}' });
  });
  it("ignores non-function output items", () => {
    expect(
      mapRawEvent({ type: "response.output_item.done", item: { type: "message" } }),
    ).toBeNull();
  });
  it("maps completed → done with usage", () => {
    expect(mapRawEvent({ type: "response.completed", response: { usage: { output_tokens: 5 } } })).toEqual(
      { kind: "done", usage: { output_tokens: 5 } },
    );
  });
  it("maps error events", () => {
    expect(mapRawEvent({ type: "error", error: { message: "boom" } })).toEqual({
      kind: "error",
      message: "boom",
    });
  });
  it("passes unknown types through as raw", () => {
    const ev = mapRawEvent({ type: "response.created" });
    expect(ev?.kind).toBe("raw");
  });
});

/** Build a fake streaming Response from SSE text. */
function sseResponse(text: string, status = 200): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(text));
      controller.close();
    },
  });
  return new Response(stream, { status, headers: { "content-type": "text/event-stream" } });
}

describe("streamResponses (integration w/ injected fetch+auth)", () => {
  const auth = async () => ({
    access: "A",
    accountId: "acc",
    auth: { access: "A", refresh: "R", expires: Date.now() + 1e9 },
  });

  it("yields normalized events from an SSE body", async () => {
    const sse =
      'data: {"type":"response.output_text.delta","delta":"He"}\n\n' +
      'data: {"type":"response.output_text.delta","delta":"llo"}\n\n' +
      'data: {"type":"response.completed","response":{"usage":{"output_tokens":2}}}\n\n' +
      "data: [DONE]\n\n";
    const fetchFn = (async () => sseResponse(sse)) as unknown as typeof fetch;

    const events: AgentEvent[] = [];
    for await (const ev of streamResponses(
      { input: [{ type: "message", role: "user", content: "hi" }] },
      { fetchFn, auth },
    )) {
      events.push(ev);
    }
    const text = events.filter((e) => e.kind === "text").map((e: any) => e.delta).join("");
    expect(text).toBe("Hello");
    expect(events.some((e) => e.kind === "done")).toBe(true);
  });

  it("surfaces an HTTP error as an error event", async () => {
    const fetchFn = (async () =>
      new Response("nope", { status: 401 })) as unknown as typeof fetch;
    const events: AgentEvent[] = [];
    for await (const ev of streamResponses({ input: [] }, { fetchFn, auth })) {
      events.push(ev);
    }
    expect(events[0]!.kind).toBe("error");
  });

  it("POSTs to the codex responses url", async () => {
    let calledUrl = "";
    const fetchFn = (async (url: string) => {
      calledUrl = url;
      return sseResponse('data: {"type":"response.completed"}\n\n');
    }) as unknown as typeof fetch;
    for await (const _ of streamResponses({ input: [] }, { fetchFn, auth })) {
      // drain
    }
    expect(calledUrl).toBe(CODEX_RESPONSES_URL);
  });
});
