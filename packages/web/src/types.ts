/** Mirrors the daemon's ServerEvent union (packages/daemon/src/sessions.ts). */
export type ServerEvent =
  | { kind: "session"; id: string; workdir: string }
  | { kind: "user"; text: string }
  | { kind: "text"; delta: string }
  | { kind: "reasoning"; delta: string }
  | { kind: "tool_call"; callId: string; name: string; args: Record<string, unknown> }
  | { kind: "tool_result"; callId: string; name: string; result: ToolResult }
  | { kind: "turn_done"; usage?: unknown }
  | { kind: "error"; message: string };

export interface ToolResult {
  output: string;
  isError: boolean;
  meta?: { before?: string; after?: string; diff?: string; exitCode?: number | null; path?: string };
}

/** UI message model. */
export type Message =
  | { id: string; role: "user"; text: string }
  | { id: string; role: "assistant"; text: string; reasoning: string }
  | {
      id: string;
      role: "tool";
      callId: string;
      name: string;
      args: Record<string, unknown>;
      result?: ToolResult;
    };
