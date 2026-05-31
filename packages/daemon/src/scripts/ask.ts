/**
 * ask — Milestone 2 demo.
 * Streams a real answer from the Codex backend (no CLI), using the
 * subscription token. Captures raw events to docs/ on first run so we can
 * confirm the exact event taxonomy.
 *
 * Run: pnpm --filter @bash-agent/daemon exec tsx src/scripts/ask.ts "your prompt"
 */
import { appendFile } from "node:fs/promises";
import { streamResponses } from "../codexClient.js";

async function main() {
  const prompt = process.argv.slice(2).join(" ") || "Say hello in one short sentence.";
  process.stdout.write(`> ${prompt}\n\n`);

  let gotText = false;
  for await (const ev of streamResponses({
    input: [{ type: "message", role: "user", content: prompt }],
    reasoningEffort: "low",
  })) {
    switch (ev.kind) {
      case "text":
        gotText = true;
        process.stdout.write(ev.delta);
        break;
      case "reasoning":
        // keep reasoning quiet in the demo; uncomment to see it
        // process.stderr.write(`\x1b[2m${ev.delta}\x1b[0m`);
        break;
      case "tool_call":
        process.stdout.write(`\n[tool_call ${ev.name} ${ev.arguments}]\n`);
        break;
      case "done":
        process.stdout.write(`\n\n[done] usage=${JSON.stringify(ev.usage)}\n`);
        break;
      case "error":
        process.stderr.write(`\n[error] ${ev.message}\n`);
        process.exitCode = 1;
        break;
      case "raw":
        // Log unmapped event types so we can refine the parser.
        await appendFile(
          new URL("../../../../docs/raw-responses-events.log", import.meta.url),
          `${ev.type}\t${JSON.stringify(ev.data).slice(0, 300)}\n`,
        ).catch(() => {});
        break;
    }
  }
  if (!gotText) process.stderr.write("\n(no text received — check docs/raw-responses-events.log)\n");
}

main();
