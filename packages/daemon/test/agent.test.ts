import { describe, it, expect } from "vitest";
import { runAgentTurn, type LoopEvent } from "../src/agent.js";
import type { AgentEvent } from "../src/codexClient.js";
import type { ExecResult } from "../src/executor.js";

/** Build a fake streamFn that replays scripted AgentEvents per iteration. */
function scriptedStream(iterations: AgentEvent[][]) {
  let call = 0;
  return async function* () {
    const events = iterations[call] ?? [{ kind: "done" } as AgentEvent];
    call++;
    for (const e of events) yield e;
  } as any;
}

const fakeDispatch = async (
  _wd: string,
  call: { name: string; args: Record<string, unknown> },
): Promise<ExecResult> => ({
  output: `ran ${call.name}(${JSON.stringify(call.args)})`,
  isError: false,
});

describe("runAgentTurn", () => {
  it("ends the turn when the model returns text and no tool calls", async () => {
    const stream = scriptedStream([
      [
        { kind: "text", delta: "All " },
        { kind: "text", delta: "done." },
        { kind: "done", usage: { output_tokens: 2 } },
      ],
    ]);
    const out: LoopEvent[] = [];
    for await (const ev of runAgentTurn("hi", [], { workdir: "/tmp", streamFn: stream, dispatch: fakeDispatch })) {
      out.push(ev);
    }
    const text = out.filter((e) => e.kind === "text").map((e: any) => e.delta).join("");
    expect(text).toBe("All done.");
    expect(out.at(-1)).toEqual({ kind: "turn_done", usage: { output_tokens: 2 } });
  });

  it("executes a tool call then continues to a final answer", async () => {
    const stream = scriptedStream([
      // iteration 1: model asks to run a tool
      [
        { kind: "reasoning", delta: "think" },
        { kind: "tool_call", callId: "c1", name: "run_bash", arguments: '{"cmd":"ls"}' },
        { kind: "done" },
      ],
      // iteration 2: model wraps up
      [
        { kind: "text", delta: "Listed the files." },
        { kind: "done" },
      ],
    ]);
    const out: LoopEvent[] = [];
    for await (const ev of runAgentTurn("list files", [], {
      workdir: "/tmp",
      streamFn: stream,
      dispatch: fakeDispatch,
    })) {
      out.push(ev);
    }
    expect(out.some((e) => e.kind === "tool_call" && e.name === "run_bash")).toBe(true);
    const tr = out.find((e) => e.kind === "tool_result") as Extract<LoopEvent, { kind: "tool_result" }>;
    expect(tr.result.output).toContain("ran run_bash");
    expect(out.some((e) => e.kind === "text" && (e as any).delta === "Listed the files.")).toBe(true);
    expect(out.at(-1)?.kind).toBe("turn_done");
  });

  it("parses tool arguments into an object for the executor", async () => {
    let receivedArgs: Record<string, unknown> | undefined;
    const stream = scriptedStream([
      [{ kind: "tool_call", callId: "c1", name: "write_file", arguments: '{"path":"x.txt","content":"hi"}' }, { kind: "done" }],
      [{ kind: "text", delta: "ok" }, { kind: "done" }],
    ]);
    const dispatch = async (_wd: string, call: { name: string; args: Record<string, unknown> }) => {
      receivedArgs = call.args;
      return { output: "ok", isError: false };
    };
    for await (const _ of runAgentTurn("write", [], { workdir: "/tmp", streamFn: stream, dispatch })) {
      /* drain */
    }
    expect(receivedArgs).toEqual({ path: "x.txt", content: "hi" });
  });

  it("stops with an error after maxIterations (loop guard)", async () => {
    // Always asks for a tool, never finishes.
    const stream = (async function* () {
      yield { kind: "tool_call", callId: "c", name: "run_bash", arguments: "{}" } as AgentEvent;
      yield { kind: "done" } as AgentEvent;
    }) as any;
    const out: LoopEvent[] = [];
    for await (const ev of runAgentTurn("loop", [], {
      workdir: "/tmp",
      streamFn: () => stream(),
      dispatch: fakeDispatch,
      maxIterations: 3,
    })) {
      out.push(ev);
    }
    expect(out.at(-1)).toMatchObject({ kind: "error" });
  });

  it("propagates a model error and stops", async () => {
    const stream = scriptedStream([[{ kind: "error", message: "backend boom" }]]);
    const out: LoopEvent[] = [];
    for await (const ev of runAgentTurn("x", [], { workdir: "/tmp", streamFn: stream, dispatch: fakeDispatch })) {
      out.push(ev);
    }
    expect(out).toEqual([{ kind: "error", message: "backend boom" }]);
  });
});
