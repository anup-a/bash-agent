/**
 * tools.ts — the tool definitions we advertise to the model (Responses
 * "function" schema). Kept tiny on purpose: four tools cover real coding work.
 *
 * See LESSONS/04-agentic-loop.md.
 */
import type { ToolDef } from "./codexClient.js";

export const TOOL_DEFS: ToolDef[] = [
  {
    type: "function",
    name: "run_bash",
    description:
      "Run a bash command in the working directory. Use for builds, tests, running code, git, ls, etc. Returns combined stdout+stderr and the exit code.",
    parameters: {
      type: "object",
      properties: {
        cmd: { type: "string", description: "The bash command to run." },
      },
      required: ["cmd"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    type: "function",
    name: "read_file",
    description: "Read a text file's contents. Path is relative to the working directory.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Relative path to the file." },
      },
      required: ["path"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    type: "function",
    name: "write_file",
    description:
      "Create or overwrite a file with the given content. Path is relative to the working directory.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Relative path to the file." },
        content: { type: "string", description: "Full new file contents." },
      },
      required: ["path", "content"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    type: "function",
    name: "apply_patch",
    description:
      "Apply a unified diff to an existing file. Prefer this for small edits; use write_file for new files or big rewrites.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Relative path to the file to patch." },
        diff: { type: "string", description: "A unified diff (with @@ hunk headers)." },
      },
      required: ["path", "diff"],
      additionalProperties: false,
    },
    strict: true,
  },
];

export const AGENT_INSTRUCTIONS = `You are bash-agent, a coding agent that works in a single project directory.
- Use the provided tools (run_bash, read_file, write_file, apply_patch) to accomplish the user's task.
- Take concrete actions rather than just describing them.
- After finishing, give a short summary of what you did. Do not ask for confirmation for routine steps.`;
