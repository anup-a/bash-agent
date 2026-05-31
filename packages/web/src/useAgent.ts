/**
 * useAgent — owns the session, the SSE subscription, and the message list.
 * Turns the daemon's ServerEvent stream into a renderable Message[].
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Message, ServerEvent } from "./types.js";

let counter = 0;
const nextId = () => `m${++counter}`;

export function useAgent() {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [workdir, setWorkdir] = useState<string>("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const esRef = useRef<EventSource | null>(null);

  // create a session + open the SSE stream on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetch("/api/session", { method: "POST" });
      const { id, workdir } = await res.json();
      if (cancelled) return;
      setSessionId(id);
      setWorkdir(workdir);

      const es = new EventSource(`/api/stream?id=${id}`);
      esRef.current = es;
      es.onmessage = (e) => handleEvent(JSON.parse(e.data) as ServerEvent);
    })();
    return () => {
      cancelled = true;
      esRef.current?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleEvent = useCallback((ev: ServerEvent) => {
    setMessages((prev) => reduce(prev, ev));
    if (ev.kind === "turn_done" || ev.kind === "error") setBusy(false);
  }, []);

  const send = useCallback(
    async (text: string) => {
      if (!sessionId || busy || !text.trim()) return;
      setBusy(true);
      await fetch("/api/message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: sessionId, text }),
      });
    },
    [sessionId, busy],
  );

  return { sessionId, workdir, messages, busy, send };
}

/** Fold one ServerEvent into the message list (immutably). */
function reduce(prev: Message[], ev: ServerEvent): Message[] {
  switch (ev.kind) {
    case "user":
      return [...prev, { id: nextId(), role: "user", text: ev.text }];

    case "text": {
      const last = prev[prev.length - 1];
      if (last?.role === "assistant") {
        return replaceLast(prev, { ...last, text: last.text + ev.delta });
      }
      return [...prev, { id: nextId(), role: "assistant", text: ev.delta, reasoning: "" }];
    }

    case "reasoning": {
      const last = prev[prev.length - 1];
      if (last?.role === "assistant") {
        return replaceLast(prev, { ...last, reasoning: last.reasoning + ev.delta });
      }
      return [...prev, { id: nextId(), role: "assistant", text: "", reasoning: ev.delta }];
    }

    case "tool_call":
      return [
        ...prev,
        { id: nextId(), role: "tool", callId: ev.callId, name: ev.name, args: ev.args },
      ];

    case "tool_result": {
      // attach result to the matching tool message
      const idx = [...prev].reverse().findIndex(
        (m) => m.role === "tool" && m.callId === ev.callId && !m.result,
      );
      if (idx === -1) return prev;
      const realIdx = prev.length - 1 - idx;
      const target = prev[realIdx] as Extract<Message, { role: "tool" }>;
      const copy = [...prev];
      copy[realIdx] = { ...target, result: ev.result };
      return copy;
    }

    default:
      return prev;
  }
}

function replaceLast(arr: Message[], m: Message): Message[] {
  const copy = [...arr];
  copy[copy.length - 1] = m;
  return copy;
}
