// The GitHub Action entry point. The runner talks to actions through
// environment variables, files and specially formatted lines of output.

import { randomUUID } from "node:crypto";
import { appendFile } from "node:fs/promises";
import { resolve } from "node:path";
import { hunt } from "./hunt.ts";
import { broken, flaky, markdown } from "./report.ts";

const input = (name: string) => (process.env[`INPUT_${name.toUpperCase()}`] ?? "").trim();

function whole(name: string, min: number): number {
  const n = Number(input(name));
  if (input(name) === "" || !Number.isInteger(n) || n < min) throw new Error(`input "${name}" must be a whole number, at least ${min}`);
  return n;
}

const escape = (s: string) => s.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
const command = (kind: "error" | "warning", message: string, title: string) =>
  console.log(`::${kind} title=${escape(title).replaceAll(":", "%3A").replaceAll(",", "%2C")}::${escape(message)}`);

async function output(name: string, value: string): Promise<void> {
  const mark = `end-${randomUUID()}`; // unguessable, so a value cannot forge another output
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `${name}<<${mark}\n${value}\n${mark}\n`);
}

async function main(): Promise<void> {
  const cmd = input("command");
  if (!cmd) throw new Error('input "command" is required');
  const allowed = whole("max-flaky", 0);
  const r = await hunt({
    command: cmd,
    runs: whole("runs", 1),
    reports: input("reports"),
    cwd: resolve(process.env.GITHUB_WORKSPACE ?? ".", input("working-directory")),
    timeoutMs: whole("timeout-minutes", 1) * 60_000,
    log: (l) => console.log(l.replace(/^::/gm, " ::")), // output must not be read as commands
  });
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, markdown(r));
  await output("flaky-count", String(flaky(r).length));
  await output("flaky-tests", JSON.stringify(flaky(r)));
  for (const t of flaky(r).slice(0, 10)) command("warning", `Failed ${t.failures} of ${t.passes + t.failures} runs: ${t.messages[0]?.text ?? ""}`, `Flaky: ${t.id}`);

  const problems: string[] = [];
  if (flaky(r).length > allowed) problems.push(`${flaky(r).length} flaky tests (${allowed} allowed)`);
  if (broken(r).length) problems.push(`${broken(r).length} tests failed in every run`);
  if (r.lostRuns.length) problems.push(`${r.lostRuns.length} runs crashed or timed out`);
  if (problems.length) {
    command("error", problems.join("; "), "flakehunter");
    process.exitCode = 1;
  }
}

main().catch((e: Error) => {
  command("error", e.message, "flakehunter");
  process.exitCode = 1;
});
