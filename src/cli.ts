#!/usr/bin/env node
import { parseArgs } from "node:util";
import { hunt } from "./hunt.ts";
import { broken, flaky, markdown, text } from "./report.ts";

const usage = `usage: flakehunter [options] -- <test command>

  -n, --runs <n>        how many times to run (default 10)
  -r, --reports <glob>  JUnit XML the command writes (default "**/junit*.xml")
  -t, --timeout <s>     limit for one run in seconds (default 600)
  -f, --format <f>      text, markdown or json

exit code: 0 none flaky, 1 flaky or broken tests, 2 could not run`;

async function main(): Promise<number> {
  const { values: v, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      runs: { type: "string", short: "n", default: "10" },
      reports: { type: "string", short: "r", default: "**/junit*.xml" },
      timeout: { type: "string", short: "t", default: "600" },
      format: { type: "string", short: "f", default: "text" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (v.help || positionals.length === 0) {
    console.error(usage);
    return v.help ? 0 : 2;
  }
  const runs = Number(v.runs);
  const timeout = Number(v.timeout);
  if (!Number.isInteger(runs) || runs < 1 || !(timeout > 0)) throw new Error("--runs and --timeout must be positive numbers");
  if (!["text", "markdown", "json"].includes(v.format)) throw new Error("--format must be text, markdown or json");
  // One argument is a shell command; several are quoted to keep their spaces.
  const quote = (s: string) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replaceAll("'", `'\\''`)}'`);
  const command = positionals.length === 1 ? positionals[0]! : positionals.map(quote).join(" ");
  const r = await hunt({ command, runs, reports: v.reports, cwd: process.cwd(), timeoutMs: timeout * 1000, log: (l) => console.error(l) });
  process.stdout.write(v.format === "json" ? JSON.stringify(r, null, 2) + "\n" : v.format === "markdown" ? markdown(r) : text(r));
  return flaky(r).length + broken(r).length + r.lostRuns.length > 0 ? 1 : 0;
}

main().then(
  (code) => (process.exitCode = code),
  (e: Error) => {
    console.error(`flakehunter: ${e.message}`);
    process.exitCode = 2;
  },
);
