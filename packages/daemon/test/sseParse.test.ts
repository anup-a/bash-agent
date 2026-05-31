import { describe, it, expect } from "vitest";
import { SseDecoder, parseSse } from "../src/sseParse.js";

describe("parseSse (whole strings)", () => {
  it("parses a single data event", () => {
    expect(parseSse("data: hello\n\n")).toEqual([{ event: undefined, data: "hello" }]);
  });

  it("strips exactly one leading space after the colon", () => {
    expect(parseSse("data:  two-spaces\n\n")[0]!.data).toBe(" two-spaces");
  });

  it("joins multiple data lines with newline", () => {
    expect(parseSse("data: a\ndata: b\n\n")[0]!.data).toBe("a\nb");
  });

  it("captures the event field", () => {
    const [e] = parseSse("event: ping\ndata: {}\n\n");
    expect(e).toEqual({ event: "ping", data: "{}" });
  });

  it("ignores comment lines", () => {
    expect(parseSse(": keep-alive\ndata: x\n\n")).toEqual([
      { event: undefined, data: "x" },
    ]);
  });

  it("handles multiple events", () => {
    const evs = parseSse("data: 1\n\ndata: 2\n\n");
    expect(evs.map((e) => e.data)).toEqual(["1", "2"]);
  });

  it("handles CRLF line endings", () => {
    expect(parseSse("data: hi\r\n\r\n")[0]!.data).toBe("hi");
  });

  it("flushes a trailing event with no final blank line", () => {
    expect(parseSse("data: last")[0]!.data).toBe("last");
  });
});

describe("SseDecoder (chunked / split across boundaries)", () => {
  it("reassembles an event split mid-line", () => {
    const d = new SseDecoder();
    expect(d.push("data: hel")).toEqual([]); // no newline yet
    const evs = [...d.push("lo\n\n")];
    expect(evs[0]!.data).toBe("hello");
  });

  it("reassembles an event split between data and blank line", () => {
    const d = new SseDecoder();
    expect(d.push("data: x\n")).toEqual([]); // event not dispatched yet
    expect(d.push("\n")[0]!.data).toBe("x"); // blank line dispatches
  });

  it("handles a chunk boundary inside CRLF", () => {
    const d = new SseDecoder();
    d.push("data: y\r");
    const evs = d.push("\n\r\n");
    expect(evs[0]!.data).toBe("y");
  });

  it("parses realistic Responses-style JSON deltas", () => {
    const stream =
      'data: {"type":"response.output_text.delta","delta":"He"}\n\n' +
      'data: {"type":"response.output_text.delta","delta":"llo"}\n\n' +
      'data: {"type":"response.completed"}\n\n' +
      "data: [DONE]\n\n";
    const evs = parseSse(stream);
    const types = evs.map((e) => {
      if (e.data === "[DONE]") return "DONE";
      return JSON.parse(e.data).type;
    });
    expect(types).toEqual([
      "response.output_text.delta",
      "response.output_text.delta",
      "response.completed",
      "DONE",
    ]);
  });
});
