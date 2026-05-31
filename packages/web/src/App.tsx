import { useEffect, useRef, useState } from "react";
import { useAgent } from "./useAgent.js";
import { MessageView } from "./components.js";

export function App() {
  const { workdir, messages, busy, send } = useAgent();
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages]);

  const submit = () => {
    if (!input.trim() || busy) return;
    send(input);
    setInput("");
  };

  return (
    <div className="flex h-full flex-col">
      {/* header */}
      <header className="flex items-center justify-between border-b border-zinc-800 px-5 py-3">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-gradient-to-br from-cyan-400 to-fuchsia-500" />
          <h1 className="font-semibold tracking-tight">bash-agent</h1>
        </div>
        <code className="text-xs text-zinc-500 truncate max-w-[50%]" title={workdir}>
          {workdir || "starting…"}
        </code>
      </header>

      {/* conversation */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 py-6">
        <div className="mx-auto flex max-w-3xl flex-col gap-4">
          {messages.length === 0 && (
            <div className="mt-20 text-center text-zinc-600">
              <p className="text-lg">Ask the agent to do something.</p>
              <p className="mt-1 text-sm">
                e.g. "create a fib.py and run it for n=10"
              </p>
            </div>
          )}
          {messages.map((m) => (
            <MessageView key={m.id} m={m} />
          ))}
          {busy && <div className="text-xs text-zinc-500">agent is working…</div>}
        </div>
      </div>

      {/* composer */}
      <div className="border-t border-zinc-800 px-5 py-4">
        <div className="mx-auto flex max-w-3xl items-end gap-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            rows={1}
            placeholder={busy ? "working…" : "Tell the agent what to do…"}
            disabled={busy}
            className="flex-1 resize-none rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm outline-none focus:border-cyan-500 disabled:opacity-50"
          />
          <button
            onClick={submit}
            disabled={busy || !input.trim()}
            className="rounded-xl bg-cyan-600 px-4 py-3 text-sm font-medium text-white hover:bg-cyan-500 disabled:opacity-40"
          >
            Send
          </button>
        </div>
      </div>
    </div>
  );
}
