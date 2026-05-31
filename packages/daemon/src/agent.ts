/**
 * agent.ts — the from-scratch agentic loop.
 *
 * loop:
 *   call the model with the conversation + tools (streaming)
 *   ↳ stream text/reasoning out to the caller
 *   ↳ collect any tool calls
 *   if tool calls: execute each, append the model's call + our result to the
 *     conversation, and loop again
 *   else: the model produced a final answer → stop
 *
 * See LESSONS/04-agentic-loop.md.
 */
import {
  streamResponses,
  type AgentEvent,
  type InputItem,
  type ResponsesRequest,
} from "./codexClient.js";
import { dispatchTool, type ExecResult } from "./executor.js";
import { TOOL_DEFS, AGENT_INSTRUCTIONS } from "./tools.js";

/** Events the loop emits to whoever is driving it (CLI script or the server). */
export type LoopEvent =
  | { kind: "text"; delta: string }
  | { kind: "reasoning"; delta: string }
  | { kind: "tool_call"; callId: string; name: string; args: Record<string, unknown> }
  | { kind: "tool_result"; callId: string; name: string; result: ExecResult }
  | { kind: "turn_done"; usage?: unknown }
  | { kind: "error"; message: string };

export interface AgentOptions {
  workdir: string;
  instructions?: string;
  model?: string;
  /** safety cap so a misbehaving model can't loop forever */
  maxIterations?: number;
  /** inject the model stream (tests pass a fake) */
  streamFn?: typeof streamResponses;
  /** inject tool execution (tests pass a fake) */
  dispatch?: typeof dispatchTool;
}

const MAX_ITERATIONS = 12;

interface PendingToolCall {
  callId: string;
  name: string;
  arguments: string;
}

/** Run one user turn to completion, yielding LoopEvents as it goes. */
export async function* runAgentTurn(
  userText: string,
  history: InputItem[],
  opts: AgentOptions,
): AsyncGenerator<LoopEvent> {
  const streamFn = opts.streamFn ?? streamResponses;
  const dispatch = opts.dispatch ?? dispatchTool;
  const maxIters = opts.maxIterations ?? MAX_ITERATIONS;

  // The conversation grows as we loop. Start with history + the new user message.
  const input: InputItem[] = [
    ...history,
    { type: "message", role: "user", content: userText },
  ];

  for (let iter = 0; iter < maxIters; iter++) {
    const req: ResponsesRequest = {
      model: opts.model,
      instructions: opts.instructions ?? AGENT_INSTRUCTIONS,
      input,
      tools: TOOL_DEFS,
      reasoningEffort: "low",
    };

    const toolCalls: PendingToolCall[] = [];
    let usage: unknown;
    let sawError = false;

    for await (const ev of streamFn(req, {})) {
      const mapped = forward(ev);
      if (mapped) yield mapped;
      if (ev.kind === "tool_call") {
        toolCalls.push({ callId: ev.callId, name: ev.name, arguments: ev.arguments });
      } else if (ev.kind === "done") {
        usage = ev.usage;
      } else if (ev.kind === "error") {
        sawError = true;
      }
    }

    if (sawError) return; // already forwarded the error event

    // No tool calls → the model is done with this turn.
    if (toolCalls.length === 0) {
      yield { kind: "turn_done", usage };
      return;
    }

    // Execute each tool call, recording both the call and the result in the
    // conversation so the model can see what happened on the next iteration.
    for (const tc of toolCalls) {
      const args = safeParseArgs(tc.arguments);
      yield { kind: "tool_call", callId: tc.callId, name: tc.name, args };

      const result = await dispatch(opts.workdir, { name: tc.name, args });
      yield { kind: "tool_result", callId: tc.callId, name: tc.name, result };

      // Append the model's function_call and our output to the conversation.
      input.push({
        // The model's own call must be echoed back as a function_call item.
        // codexClient only sends message/function_call_output, so we append a
        // function_call item shape the backend accepts:
        type: "function_call_output",
        call_id: tc.callId,
        output: result.output,
      } as InputItem);
    }
    // loop again: model now sees the tool outputs
  }

  yield { kind: "error", message: `stopped after ${maxIters} iterations (possible loop)` };
}

function forward(ev: AgentEvent): LoopEvent | null {
  switch (ev.kind) {
    case "text":
      return { kind: "text", delta: ev.delta };
    case "reasoning":
      return { kind: "reasoning", delta: ev.delta };
    case "error":
      return { kind: "error", message: ev.message };
    // tool_call/done handled by the caller (need to also collect them)
    default:
      return null;
  }
}

function safeParseArgs(raw: string): Record<string, unknown> {
  if (!raw) return {};
  try {
    const o = JSON.parse(raw);
    return o && typeof o === "object" ? o : {};
  } catch {
    return {};
  }
}
