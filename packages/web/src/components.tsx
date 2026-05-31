import { useState } from "react";
import type { Message, ToolResult } from "./types.js";

export function UserBubble({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[80%] rounded-2xl bg-sky-600/90 px-4 py-2 text-white whitespace-pre-wrap">
        {text}
      </div>
    </div>
  );
}

export function AssistantBubble({ text, reasoning }: { text: string; reasoning: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-1">
      {reasoning && (
        <button
          onClick={() => setOpen((o) => !o)}
          className="self-start text-xs text-zinc-500 hover:text-zinc-300"
        >
          {open ? "▾ hide reasoning" : "▸ show reasoning"}
        </button>
      )}
      {open && reasoning && (
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-xs text-zinc-400 whitespace-pre-wrap">
          {reasoning}
        </div>
      )}
      {text && (
        <div className="max-w-[85%] rounded-2xl bg-zinc-800/80 px-4 py-2 text-zinc-100 whitespace-pre-wrap">
          {text}
        </div>
      )}
    </div>
  );
}

function Diff({ before = "", after = "" }: { before?: string; after?: string }) {
  const b = before.split("\n");
  const a = after.split("\n");
  const max = Math.max(b.length, a.length);
  const rows = [];
  for (let i = 0; i < max; i++) {
    const bl = b[i];
    const al = a[i];
    if (bl === al) rows.push(<div key={i} className="text-zinc-500"> {al ?? ""}</div>);
    else {
      if (bl !== undefined && bl !== "") rows.push(<div key={`b${i}`} className="bg-red-950/40 text-red-300">- {bl}</div>);
      if (al !== undefined && al !== "") rows.push(<div key={`a${i}`} className="bg-green-950/40 text-green-300">+ {al}</div>);
    }
  }
  return <div className="font-mono text-xs leading-5">{rows}</div>;
}

export function ToolCard({
  name,
  args,
  result,
}: {
  name: string;
  args: Record<string, unknown>;
  result?: ToolResult;
}) {
  const running = !result;
  const err = result?.isError;
  const isFileEdit = (name === "write_file" || name === "apply_patch") && result?.meta;

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-zinc-800">
        <span
          className={`h-2 w-2 rounded-full ${
            running ? "bg-amber-400 animate-pulse" : err ? "bg-red-500" : "bg-green-500"
          }`}
        />
        <span className="font-mono text-sm text-cyan-300">{name}</span>
        <span className="font-mono text-xs text-zinc-500 truncate">
          {name === "run_bash" ? String(args.cmd ?? "") : String(args.path ?? "")}
        </span>
      </div>
      {result && (
        <div className="px-3 py-2">
          {isFileEdit ? (
            <Diff before={result.meta?.before} after={result.meta?.after} />
          ) : (
            <pre className={`font-mono text-xs whitespace-pre-wrap ${err ? "text-red-300" : "text-zinc-300"}`}>
              {result.output}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

export function MessageView({ m }: { m: Message }) {
  if (m.role === "user") return <UserBubble text={m.text} />;
  if (m.role === "assistant") return <AssistantBubble text={m.text} reasoning={m.reasoning} />;
  return <ToolCard name={m.name} args={m.args} result={m.result} />;
}
