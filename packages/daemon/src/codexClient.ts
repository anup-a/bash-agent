/**
 * codexClient.ts — call the Codex Responses backend directly with the
 * subscription token, and stream normalized agent events.
 *
 * This is the from-scratch alternative to the `codex` CLI: same backend,
 * our own request + parsing. See LESSONS/02-responses-api-protocol.md.
 */
import { getValidAuth, type CodexAuth } from "./auth.js";
import { SseDecoder } from "./sseParse.js";

export const CODEX_RESPONSES_URL =
  "https://chatgpt.com/backend-api/codex/responses";
/**
 * Default model. The ChatGPT-account Codex backend accepts plain `gpt-5.5` /
 * `gpt-5.2` (NOT the `-codex` suffixed names, and NOT `gpt-5.1*`). Verified live.
 */
export const DEFAULT_MODEL = "gpt-5.5";
/** The backend rejects requests without `instructions`. */
export const DEFAULT_INSTRUCTIONS = "You are bash-agent, a concise coding assistant.";

/** A tool definition in Responses "function" form. */
export interface ToolDef {
  type: "function";
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  strict?: boolean;
}

/** One item of conversation input (our friendly shape; normalized before send). */
export type InputItem =
  | { type: "message"; role: "user" | "assistant"; content: string }
  | {
      /**
       * The model's own tool call, echoed back so the backend can match it to
       * its output. REQUIRED before a function_call_output with the same call_id,
       * or the backend 400s "No tool call found for function call output".
       */
      type: "function_call";
      call_id: string;
      name: string;
      arguments: string;
    }
  | {
      type: "function_call_output";
      call_id: string;
      output: string;
    };

/**
 * The Responses API requires message `content` to be an array of typed parts,
 * not a bare string. User/assistant text uses `input_text`. Convert our
 * friendly InputItem into the wire shape the backend accepts.
 */
export function toWireInput(items: InputItem[]): unknown[] {
  return items.map((it) => {
    if (it.type === "message") {
      return {
        type: "message",
        role: it.role,
        content: [{ type: "input_text", text: it.content }],
      };
    }
    return it; // function_call / function_call_output already match the wire shape
  });
}

/** Normalized events we yield to the rest of the daemon. */
export type AgentEvent =
  | { kind: "text"; delta: string }
  | { kind: "reasoning"; delta: string }
  | {
      kind: "tool_call";
      callId: string;
      name: string;
      /** complete JSON-string arguments once known */
      arguments: string;
    }
  | { kind: "done"; usage?: unknown }
  | { kind: "error"; message: string }
  | { kind: "raw"; type: string; data: unknown }; // passthrough for debugging

export interface ResponsesRequest {
  model?: string;
  instructions?: string;
  input: InputItem[];
  tools?: ToolDef[];
  /** "none" | "low" | "medium" | "high" (NOT "minimal" on this backend) */
  reasoningEffort?: "none" | "low" | "medium" | "high";
  sessionId?: string;
}

/** Build the headers the Codex backend requires. */
export function buildHeaders(access: string, accountId: string, sessionId: string): Headers {
  const h = new Headers();
  h.set("Authorization", `Bearer ${access}`);
  h.set("chatgpt-account-id", accountId);
  h.set("OpenAI-Beta", "responses=experimental");
  h.set("originator", "codex_cli_rs");
  h.set("session_id", sessionId);
  h.set("Content-Type", "application/json");
  h.set("Accept", "text/event-stream");
  return h;
}

/** Build the JSON body for the Responses request. */
export function buildBody(req: ResponsesRequest): Record<string, unknown> {
  return {
    model: req.model ?? DEFAULT_MODEL,
    // The backend 400s without instructions — always send something.
    instructions: req.instructions ?? DEFAULT_INSTRUCTIONS,
    input: toWireInput(req.input),
    tools: req.tools ?? [],
    tool_choice: "auto",
    parallel_tool_calls: false,
    // The ChatGPT backend requires store:false (confirmed via the reference impl).
    store: false,
    stream: true,
    ...(req.reasoningEffort
      ? { reasoning: { effort: req.reasoningEffort } }
      : {}),
  };
}

/**
 * Map a single raw Responses SSE JSON object to a normalized AgentEvent (or null).
 * Pure + exported so it can be unit-tested against captured fixtures.
 */
export function mapRawEvent(obj: {
  type?: string;
  delta?: string;
  item?: { type?: string; name?: string; call_id?: string; arguments?: string };
  response?: { usage?: unknown };
  usage?: unknown;
  error?: { message?: string };
  message?: string;
}): AgentEvent | null {
  const t = obj.type ?? "";
  switch (t) {
    case "response.output_text.delta":
      return { kind: "text", delta: obj.delta ?? "" };
    case "response.reasoning_summary_text.delta":
    case "response.reasoning_text.delta":
      return { kind: "reasoning", delta: obj.delta ?? "" };
    case "response.output_item.done": {
      const it = obj.item;
      if (it?.type === "function_call") {
        return {
          kind: "tool_call",
          callId: it.call_id ?? "",
          name: it.name ?? "",
          arguments: it.arguments ?? "",
        };
      }
      return null;
    }
    case "response.completed":
      return { kind: "done", usage: obj.response?.usage ?? obj.usage };
    case "error":
    case "response.failed":
      return { kind: "error", message: obj.error?.message ?? obj.message ?? "unknown error" };
    default:
      return { kind: "raw", type: t, data: obj };
  }
}

/**
 * Stream a turn. Yields normalized AgentEvents.
 * `deps` lets tests inject auth + fetch.
 */
export async function* streamResponses(
  req: ResponsesRequest,
  deps: {
    fetchFn?: typeof fetch;
    auth?: () => Promise<{ access: string; accountId: string; auth: CodexAuth }>;
  } = {},
): AsyncGenerator<AgentEvent> {
  const fetchFn = deps.fetchFn ?? fetch;
  const getAuth = deps.auth ?? (() => getValidAuth());
  const sessionId = req.sessionId ?? cryptoRandomId();

  const { access, accountId } = await getAuth();
  const res = await fetchFn(CODEX_RESPONSES_URL, {
    method: "POST",
    headers: buildHeaders(access, accountId, sessionId),
    body: JSON.stringify(buildBody(req)),
  });

  if (!res.ok || !res.body) {
    const body = await res.text().catch(() => "");
    yield { kind: "error", message: `HTTP ${res.status}: ${body.slice(0, 300)}` };
    return;
  }

  const decoder = new SseDecoder();
  const reader = res.body.getReader();
  const td = new TextDecoder();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    const chunk = td.decode(value, { stream: true });
    for (const ev of decoder.push(chunk)) {
      const mapped = handleSseEvent(ev.data);
      if (mapped) yield mapped;
    }
  }
  for (const ev of decoder.flush()) {
    const mapped = handleSseEvent(ev.data);
    if (mapped) yield mapped;
  }
}

function handleSseEvent(data: string): AgentEvent | null {
  if (!data || data === "[DONE]") return null;
  let obj: Parameters<typeof mapRawEvent>[0];
  try {
    obj = JSON.parse(data);
  } catch {
    return { kind: "raw", type: "parse_error", data };
  }
  return mapRawEvent(obj);
}

function cryptoRandomId(): string {
  // Node 20 has global crypto.randomUUID
  return globalThis.crypto?.randomUUID?.() ?? `sess-${Date.now()}`;
}
