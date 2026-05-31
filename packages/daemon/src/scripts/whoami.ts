/**
 * whoami — Milestone 1 demo.
 * Loads the Codex token, refreshes if needed, prints a MASKED summary.
 * Run: pnpm --filter @bash-agent/daemon whoami
 */
import { getValidAuth, authFilePath, jwtExpiryMs } from "../auth.js";

function mask(token: string): string {
  if (token.length <= 12) return "****";
  return `${token.slice(0, 6)}…${token.slice(-4)} (${token.length} chars)`;
}

async function main() {
  const path = authFilePath();
  console.log(`auth file: ${path}`);
  try {
    const { access, accountId } = await getValidAuth(path);
    const exp = jwtExpiryMs(access);
    console.log("✓ authenticated");
    console.log(`  account id : ${accountId}`);
    console.log(`  access     : ${mask(access)}`);
    console.log(
      `  expires    : ${exp ? new Date(exp).toISOString() : "unknown"}`,
    );
  } catch (err) {
    console.error("✗ auth failed:", (err as Error).message);
    process.exitCode = 1;
  }
}

main();
