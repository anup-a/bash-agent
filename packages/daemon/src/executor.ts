/**
 * executor.ts — the agent's hands. Runs the four tools inside a workdir sandbox.
 *
 * Every tool is scoped to a single working directory. Paths are resolved and
 * checked so the model can never read/write outside it (the security boundary).
 *
 * See LESSONS/05-safe-file-ops-and-bash.md.
 */
import { spawn } from "node:child_process";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve, relative, isAbsolute, dirname } from "node:path";

export interface ExecResult {
  /** human-facing text fed back to the model as the tool result */
  output: string;
  /** true if the tool failed (model should see the error and adapt) */
  isError: boolean;
  /** structured extras for the UI (exit code, diff, etc.) */
  meta?: Record<string, unknown>;
}

export interface ToolCall {
  name: string;
  /** parsed arguments object */
  args: Record<string, unknown>;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_OUTPUT = 16_000; // keep tool output from blowing up context

/** Resolve a model-supplied path against the workdir and reject escapes. */
export function resolveInWorkdir(workdir: string, p: string): string {
  const base = resolve(workdir);
  // Reject absolute paths outright; everything is relative to the sandbox.
  const joined = isAbsolute(p) ? p : resolve(base, p);
  const rel = relative(base, joined);
  if (rel === "" || rel === ".") return base;
  if (rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error(`path escapes workdir: ${p}`);
  }
  return joined;
}

function clamp(s: string): string {
  return s.length > MAX_OUTPUT ? s.slice(0, MAX_OUTPUT) + "\n…[truncated]" : s;
}

/** run_bash — execute a shell command inside the workdir, capture output. */
export async function runBash(
  workdir: string,
  cmd: string,
  opts: { timeoutMs?: number; onChunk?: (stream: "stdout" | "stderr", chunk: string) => void } = {},
): Promise<ExecResult> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return new Promise((resolveP) => {
    // NOTE: `-c` only, NOT `-lc`. A login shell (`-l`) sources profile files,
    // which can hang or block in non-interactive environments (cost us a 30s
    // timeout on a bare `echo hi`). See LESSON 05.
    const child = spawn("/bin/bash", ["-c", cmd], { cwd: resolve(workdir) });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);

    child.stdout.on("data", (d) => {
      const s = d.toString();
      stdout += s;
      opts.onChunk?.("stdout", s);
    });
    child.stderr.on("data", (d) => {
      const s = d.toString();
      stderr += s;
      opts.onChunk?.("stderr", s);
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      resolveP({ output: `failed to spawn: ${err.message}`, isError: true });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const combined = [stdout, stderr].filter(Boolean).join("\n");
      if (timedOut) {
        resolveP({
          output: clamp(combined) + `\n[killed: timed out after ${timeoutMs}ms]`,
          isError: true,
          meta: { exitCode: null, timedOut: true },
        });
        return;
      }
      resolveP({
        output: clamp(combined) || `[exit ${code}]`,
        isError: code !== 0,
        meta: { exitCode: code },
      });
    });
  });
}

/** read_file — return file contents (workdir-scoped). */
export async function readFileTool(workdir: string, path: string): Promise<ExecResult> {
  try {
    const abs = resolveInWorkdir(workdir, path);
    const content = await readFile(abs, "utf8");
    return { output: clamp(content), isError: false, meta: { path } };
  } catch (e) {
    return { output: `read_file error: ${(e as Error).message}`, isError: true };
  }
}

/** write_file — create/overwrite a file (workdir-scoped), return a tiny diff hint. */
export async function writeFileTool(
  workdir: string,
  path: string,
  content: string,
): Promise<ExecResult> {
  try {
    const abs = resolveInWorkdir(workdir, path);
    let before = "";
    try {
      before = await readFile(abs, "utf8");
    } catch {
      /* new file */
    }
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, content, "utf8");
    return {
      output: `wrote ${path} (${content.length} bytes)`,
      isError: false,
      meta: { path, before, after: content },
    };
  } catch (e) {
    return { output: `write_file error: ${(e as Error).message}`, isError: true };
  }
}

/**
 * apply_patch — apply a minimal unified diff to a single file.
 * We support the common case (one file, context/+/- lines). For anything
 * exotic the model can fall back to write_file.
 */
export async function applyPatchTool(workdir: string, path: string, diff: string): Promise<ExecResult> {
  try {
    const abs = resolveInWorkdir(workdir, path);
    let before = "";
    try {
      before = await readFile(abs, "utf8");
    } catch {
      /* new file */
    }
    const after = applyUnifiedDiff(before, diff);
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, after, "utf8");
    return {
      output: `patched ${path}`,
      isError: false,
      meta: { path, before, after, diff },
    };
  } catch (e) {
    return { output: `apply_patch error: ${(e as Error).message}`, isError: true };
  }
}

/**
 * Apply a unified diff body (the hunks only) to source text.
 * Minimal implementation: walks hunks, matches context, applies +/- lines.
 * Exported for testing.
 */
export function applyUnifiedDiff(source: string, diff: string): string {
  const srcLines = source.length ? source.split("\n") : [];
  const out: string[] = [];
  let si = 0;
  const diffLines = diff.split("\n");
  let i = 0;

  // Skip file headers if present (---/+++).
  while (i < diffLines.length && !diffLines[i]!.startsWith("@@")) {
    if (diffLines[i]!.startsWith("---") || diffLines[i]!.startsWith("+++")) i++;
    else if (diffLines[i]!.trim() === "") i++;
    else break;
  }

  if (i >= diffLines.length || !diffLines[i]!.startsWith("@@")) {
    throw new Error("unsupported diff: no @@ hunk header found");
  }

  for (; i < diffLines.length; i++) {
    const line = diffLines[i]!;
    if (line.startsWith("@@")) {
      const m = /@@ -(\d+)(?:,\d+)? \+\d+(?:,\d+)? @@/.exec(line);
      if (!m) throw new Error(`bad hunk header: ${line}`);
      const start = parseInt(m[1]!, 10) - 1; // 0-based
      // copy untouched lines up to the hunk start
      while (si < start && si < srcLines.length) out.push(srcLines[si++]!);
      continue;
    }
    if (line.startsWith(" ")) {
      out.push(srcLines[si] ?? line.slice(1));
      si++;
    } else if (line.startsWith("-")) {
      si++; // drop a source line
    } else if (line.startsWith("+")) {
      out.push(line.slice(1)); // add a new line
    } else if (line === "\\ No newline at end of file") {
      // ignore
    } else if (line === "") {
      // trailing blank in the diff; ignore
    } else {
      throw new Error(`unexpected diff line: ${JSON.stringify(line)}`);
    }
  }
  // copy any remaining source
  while (si < srcLines.length) out.push(srcLines[si++]!);
  return out.join("\n");
}

/** Dispatch a parsed tool call to the right implementation. */
export async function dispatchTool(
  workdir: string,
  call: ToolCall,
  onChunk?: (stream: "stdout" | "stderr", chunk: string) => void,
): Promise<ExecResult> {
  switch (call.name) {
    case "run_bash":
      return runBash(workdir, String(call.args.cmd ?? ""), { onChunk });
    case "read_file":
      return readFileTool(workdir, String(call.args.path ?? ""));
    case "write_file":
      return writeFileTool(workdir, String(call.args.path ?? ""), String(call.args.content ?? ""));
    case "apply_patch":
      return applyPatchTool(workdir, String(call.args.path ?? ""), String(call.args.diff ?? ""));
    default:
      return { output: `unknown tool: ${call.name}`, isError: true };
  }
}
