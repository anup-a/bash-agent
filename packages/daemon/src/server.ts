/**
 * server.ts — the local daemon HTTP + SSE surface.
 *
 * Endpoints:
 *   POST /api/session        -> { id, workdir }
 *   GET  /api/stream?id=...   -> SSE: ServerEvents for that session
 *   POST /api/message         -> { id, text }; starts a turn, streams over SSE
 *   GET  /api/health
 *
 * No framework — Node's http is plenty for a localhost daemon.
 * See LESSONS/06-browser-first-agent-ui.md.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { runAgentTurn } from "./agent.js";
import {
  createSession,
  getSession,
  subscribe,
  emit,
  recordAssistant,
  recordUser,
  type Session,
  type ServerEvent,
} from "./sessions.js";

const PORT = Number(process.env.PORT ?? 4400);

function cors(res: ServerResponse) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

function json(res: ServerResponse, status: number, body: unknown) {
  cors(res);
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

/** Run one agent turn, fanning every LoopEvent out to the session's subscribers. */
async function runTurn(session: Session, text: string) {
  session.busy = true;
  recordUser(session, text);
  emit(session, { kind: "user", text });

  let assistantText = "";
  try {
    for await (const ev of runAgentTurn(text, session.history.slice(0, -1), {
      workdir: session.workdir,
    })) {
      if (ev.kind === "text") assistantText += ev.delta;
      emit(session, ev as ServerEvent);
    }
  } catch (err) {
    emit(session, { kind: "error", message: (err as Error).message });
  } finally {
    recordAssistant(session, assistantText);
    session.busy = false;
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);

  if (req.method === "OPTIONS") {
    cors(res);
    res.writeHead(204);
    res.end();
    return;
  }

  if (url.pathname === "/api/health") {
    return json(res, 200, { ok: true });
  }

  if (url.pathname === "/api/session" && req.method === "POST") {
    const session = await createSession();
    return json(res, 200, { id: session.id, workdir: session.workdir });
  }

  if (url.pathname === "/api/stream" && req.method === "GET") {
    const id = url.searchParams.get("id") ?? "";
    const session = getSession(id);
    if (!session) return json(res, 404, { error: "no such session" });

    cors(res);
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    res.write(`data: ${JSON.stringify({ kind: "session", id: session.id, workdir: session.workdir })}\n\n`);

    const unsub = subscribe(session, (ev) => {
      res.write(`data: ${JSON.stringify(ev)}\n\n`);
    });
    // keep-alive comment every 15s so proxies don't close the stream
    const ka = setInterval(() => res.write(": keep-alive\n\n"), 15_000);
    req.on("close", () => {
      clearInterval(ka);
      unsub();
    });
    return;
  }

  if (url.pathname === "/api/message" && req.method === "POST") {
    const body = (await readBody(req).catch(() => ({}))) as { id?: string; text?: string };
    const session = body.id ? getSession(body.id) : undefined;
    if (!session) return json(res, 404, { error: "no such session" });
    if (session.busy) return json(res, 409, { error: "session busy" });
    if (!body.text?.trim()) return json(res, 400, { error: "empty message" });

    // fire-and-forget: the turn streams over the SSE channel
    void runTurn(session, body.text);
    return json(res, 202, { ok: true });
  }

  json(res, 404, { error: "not found" });
});

server.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`bash-agent daemon on http://localhost:${PORT}`);
});
