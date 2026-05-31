/**
 * sseParse.ts — parse a Server-Sent Events byte stream into events.
 *
 * SSE framing (https://html.spec.whatwg.org/multipage/server-sent-events.html):
 *   - a stream is UTF-8 text split into lines (\n, \r, or \r\n)
 *   - lines accumulate into an event; a BLANK line dispatches it
 *   - `field: value` lines; leading space after the colon is stripped
 *   - we care about `event:` (type) and `data:` (payload; multiple data lines join with \n)
 *   - lines starting with `:` are comments (ignore)
 *
 * The Codex/Responses backend sends `data:` lines containing JSON, and the
 * event type in the JSON's own `type` field (e.g. "response.output_text.delta").
 * Some servers also set the SSE `event:` field. We surface both.
 *
 * See LESSONS/03-streaming-sse-parsing.md.
 */

export interface SseEvent {
  /** SSE `event:` field if present (often empty for Responses). */
  event?: string;
  /** Raw joined `data:` payload (usually a JSON string). */
  data: string;
}

/**
 * Incremental SSE parser. Feed it chunks (strings); it yields complete events.
 * Handles events split across chunk boundaries — the core gotcha of streaming.
 */
export class SseDecoder {
  private buffer = "";
  private dataLines: string[] = [];
  private eventType: string | undefined;

  /** Feed a chunk of text; returns any events completed by this chunk. */
  push(chunk: string): SseEvent[] {
    this.buffer += chunk;
    const out: SseEvent[] = [];

    // Normalize CRLF/CR to LF, then split on LF keeping the trailing partial.
    let nl: number;
    // Replace \r\n and lone \r progressively is tricky with partials; simplest:
    // only process up to the last newline, keep the rest buffered.
    this.buffer = this.buffer.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    while ((nl = this.buffer.indexOf("\n")) !== -1) {
      const line = this.buffer.slice(0, nl);
      this.buffer = this.buffer.slice(nl + 1);
      const ev = this.handleLine(line);
      if (ev) out.push(ev);
    }
    return out;
  }

  /** Flush a trailing event if the stream ended without a final blank line. */
  flush(): SseEvent[] {
    const out: SseEvent[] = [];
    if (this.buffer.length > 0) {
      const ev = this.handleLine(this.buffer);
      this.buffer = "";
      if (ev) out.push(ev);
    }
    const ev = this.dispatch();
    if (ev) out.push(ev);
    return out;
  }

  private handleLine(line: string): SseEvent | null {
    if (line === "") {
      // blank line → dispatch
      return this.dispatch();
    }
    if (line.startsWith(":")) return null; // comment

    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1); // strip one leading space

    if (field === "data") this.dataLines.push(value);
    else if (field === "event") this.eventType = value;
    // ignore id/retry for our purposes
    return null;
  }

  private dispatch(): SseEvent | null {
    if (this.dataLines.length === 0 && this.eventType === undefined) return null;
    const data = this.dataLines.join("\n");
    const event = this.eventType;
    this.dataLines = [];
    this.eventType = undefined;
    if (data === "" && event === undefined) return null;
    return { event, data };
  }
}

/** Convenience: parse a full SSE string into events (non-streaming). */
export function parseSse(text: string): SseEvent[] {
  const d = new SseDecoder();
  return [...d.push(text), ...d.flush()];
}
