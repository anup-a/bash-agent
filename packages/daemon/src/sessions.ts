/**
 * sessions.ts — in-memory session store + SSE event bus.
 *
 * A session owns a workdir and the running conversation history. Each session
 * has a set of SSE subscribers (browser tabs) that receive LoopEvents as the
 * agent runs. See LESSONS/06-browser-first-agent-ui.md.
 */
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { InputItem } from "./codexClient.js";
import type { LoopEvent } from "./agent.js";

export interface Session {
  id: string;
  workdir: string;
  history: InputItem[];
  /** true while a turn is in flight (one turn at a time per session) */
  busy: boolean;
  subscribers: Set<(ev: ServerEvent) => void>;
}

/** What we push over SSE. LoopEvent plus a couple of lifecycle markers. */
export type ServerEvent =
  | LoopEvent
  | { kind: "session"; id: string; workdir: string }
  | { kind: "user"; text: string };

const sessions = new Map<string, Session>();

export async function createSession(workdir?: string): Promise<Session> {
  const id = globalThis.crypto.randomUUID();
  const dir = workdir ?? (await mkdtemp(join(tmpdir(), "bash-agent-")));
  const session: Session = {
    id,
    workdir: dir,
    history: [],
    busy: false,
    subscribers: new Set(),
  };
  sessions.set(id, session);
  return session;
}

export function getSession(id: string): Session | undefined {
  return sessions.get(id);
}

export function subscribe(
  session: Session,
  fn: (ev: ServerEvent) => void,
): () => void {
  session.subscribers.add(fn);
  return () => session.subscribers.delete(fn);
}

export function emit(session: Session, ev: ServerEvent): void {
  for (const fn of session.subscribers) {
    try {
      fn(ev);
    } catch {
      /* a dead subscriber shouldn't break the others */
    }
  }
}

/** Append the final assistant text to history so the next turn has context. */
export function recordAssistant(session: Session, text: string): void {
  if (text.trim()) {
    session.history.push({ type: "message", role: "assistant", content: text });
  }
}

export function recordUser(session: Session, text: string): void {
  session.history.push({ type: "message", role: "user", content: text });
}
