/**
 * agent-run — Milestone 3 demo (headless).
 * Runs the full agentic loop against a real workdir + the real Codex backend.
 *
 * Usage:
 *   pnpm --filter @bash-agent/daemon exec tsx src/scripts/agent-run.ts "<task>" [workdir]
 * Default task: create hello.py and run it.
 */
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runAgentTurn } from "../agent.js";

async function main() {
  const task =
    process.argv[2] ||
    "Create a file hello.py that prints 'hello from bash-agent', then run it with python3 and show the output.";
  const workdir = process.argv[3] || (await mkdtemp(join(tmpdir(), "bash-agent-run-")));

  console.log(`workdir: ${workdir}`);
  console.log(`task:    ${task}\n`);

  for await (const ev of runAgentTurn(task, [], { workdir })) {
    switch (ev.kind) {
      case "text":
        process.stdout.write(ev.delta);
        break;
      case "reasoning":
        // dim reasoning
        process.stdout.write(`\x1b[2m${ev.delta}\x1b[0m`);
        break;
      case "tool_call":
        process.stdout.write(`\n\x1b[36m▶ ${ev.name}(${JSON.stringify(ev.args)})\x1b[0m\n`);
        break;
      case "tool_result":
        process.stdout.write(
          `\x1b[${ev.result.isError ? 31 : 32}m${ev.result.output}\x1b[0m\n`,
        );
        break;
      case "turn_done":
        process.stdout.write(`\n\n\x1b[2m[done] ${JSON.stringify(ev.usage)}\x1b[0m\n`);
        break;
      case "error":
        process.stderr.write(`\n\x1b[31m[error] ${ev.message}\x1b[0m\n`);
        process.exitCode = 1;
        break;
    }
  }
}

main();
