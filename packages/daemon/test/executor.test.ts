import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  resolveInWorkdir,
  runBash,
  readFileTool,
  writeFileTool,
  applyPatchTool,
  applyUnifiedDiff,
  dispatchTool,
} from "../src/executor.js";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "ba-exec-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("resolveInWorkdir (the security boundary)", () => {
  it("resolves a relative path inside the workdir", () => {
    expect(resolveInWorkdir(dir, "a/b.txt")).toBe(join(dir, "a/b.txt"));
  });
  it("rejects ../ escapes", () => {
    expect(() => resolveInWorkdir(dir, "../secret")).toThrow(/escapes/);
  });
  it("rejects absolute paths outside the workdir", () => {
    expect(() => resolveInWorkdir(dir, "/etc/passwd")).toThrow(/escapes/);
  });
  it("allows the workdir root itself", () => {
    expect(resolveInWorkdir(dir, ".")).toBe(dir);
  });
});

describe("runBash", () => {
  it("captures stdout and exit 0", async () => {
    const r = await runBash(dir, "echo hello");
    expect(r.output).toContain("hello");
    expect(r.isError).toBe(false);
    expect(r.meta?.exitCode).toBe(0);
  });
  it("marks non-zero exit as error", async () => {
    const r = await runBash(dir, "exit 3");
    expect(r.isError).toBe(true);
    expect(r.meta?.exitCode).toBe(3);
  });
  it("runs in the workdir", async () => {
    const r = await runBash(dir, "pwd");
    expect(r.output).toContain(dir.split("/").pop()!);
  });
  it("times out a hung command", async () => {
    const r = await runBash(dir, "sleep 5", { timeoutMs: 150 });
    expect(r.isError).toBe(true);
    expect(r.meta?.timedOut).toBe(true);
  });
  it("streams chunks via onChunk", async () => {
    const chunks: string[] = [];
    await runBash(dir, "echo streamed", { onChunk: (_s, c) => chunks.push(c) });
    expect(chunks.join("")).toContain("streamed");
  });
});

describe("read/write file tools", () => {
  it("writes then reads back", async () => {
    const w = await writeFileTool(dir, "note.txt", "hi there");
    expect(w.isError).toBe(false);
    const r = await readFileTool(dir, "note.txt");
    expect(r.output).toBe("hi there");
  });
  it("write refuses to escape the sandbox", async () => {
    const w = await writeFileTool(dir, "../evil.txt", "x");
    expect(w.isError).toBe(true);
    expect(w.output).toMatch(/escapes/);
  });
  it("read of a missing file is an error, not a throw", async () => {
    const r = await readFileTool(dir, "nope.txt");
    expect(r.isError).toBe(true);
  });
  it("write creates nested dirs", async () => {
    const w = await writeFileTool(dir, "a/b/c.txt", "deep");
    expect(w.isError).toBe(false);
    expect(await readFile(join(dir, "a/b/c.txt"), "utf8")).toBe("deep");
  });
});

describe("applyUnifiedDiff", () => {
  it("applies a simple change hunk", () => {
    const src = "line1\nline2\nline3";
    const diff = ["@@ -1,3 +1,3 @@", " line1", "-line2", "+CHANGED", " line3"].join("\n");
    expect(applyUnifiedDiff(src, diff)).toBe("line1\nCHANGED\nline3");
  });
  it("applies an addition", () => {
    const src = "a\nb";
    const diff = ["@@ -1,2 +1,3 @@", " a", " b", "+c"].join("\n");
    expect(applyUnifiedDiff(src, diff)).toBe("a\nb\nc");
  });
  it("throws on a diff with no hunk", () => {
    expect(() => applyUnifiedDiff("x", "not a diff")).toThrow();
  });
});

describe("applyPatchTool", () => {
  it("patches a file on disk", async () => {
    await writeFile(join(dir, "f.txt"), "one\ntwo\nthree");
    const diff = ["@@ -1,3 +1,3 @@", " one", "-two", "+TWO", " three"].join("\n");
    const r = await applyPatchTool(dir, "f.txt", diff);
    expect(r.isError).toBe(false);
    expect(await readFile(join(dir, "f.txt"), "utf8")).toBe("one\nTWO\nthree");
  });
});

describe("dispatchTool", () => {
  it("routes run_bash", async () => {
    const r = await dispatchTool(dir, { name: "run_bash", args: { cmd: "echo via-dispatch" } });
    expect(r.output).toContain("via-dispatch");
  });
  it("routes write_file + read_file", async () => {
    await dispatchTool(dir, { name: "write_file", args: { path: "d.txt", content: "data" } });
    const r = await dispatchTool(dir, { name: "read_file", args: { path: "d.txt" } });
    expect(r.output).toBe("data");
  });
  it("errors on an unknown tool", async () => {
    const r = await dispatchTool(dir, { name: "rm_rf_everything", args: {} });
    expect(r.isError).toBe(true);
  });
});
