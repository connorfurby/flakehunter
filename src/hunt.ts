// Runs the test command repeatedly and collects its reports.

import { spawn } from "node:child_process";
import { glob, readFile, rm, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { analyze, type TestReport } from "./analyze.ts";
import { parseJUnit, type TestCase } from "./junit.ts";

export interface Options {
  command: string;
  runs: number;
  /** Where the command writes its JUnit XML, relative to cwd. */
  reports: string;
  cwd: string;
  timeoutMs: number;
  log: (line: string) => void;
}

export interface RunInfo {
  exitCode: number | null;
  timedOut: boolean;
  seconds: number;
  tests: number;
  failures: number;
}

export interface Result {
  runs: RunInfo[];
  tests: TestReport[];
  /** Runs that ended without any report: a crash, or a hang. */
  lostRuns: number[];
}

function execute(o: Options, run: number): Promise<{ exitCode: number | null; timedOut: boolean; tail: string }> {
  return new Promise((done, fail) => {
    const child = spawn(o.command, {
      cwd: o.cwd,
      shell: true,
      // Its own process group, so a timeout also stops what the shell started.
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
      // For test runners that can shuffle: a new order each run exposes tests
      // that depend on others having run first.
      env: { ...process.env, FLAKEHUNTER_RUN: String(run), FLAKEHUNTER_SEED: String(run * 7919) },
    });
    let tail = "";
    const keep = (b: Buffer) => (tail = (tail + b.toString()).slice(-4000));
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (process.platform === "win32" || child.pid === undefined) child.kill("SIGKILL");
        else process.kill(-child.pid, "SIGKILL");
      } catch {
        // it finished just now
      }
    }, o.timeoutMs);
    child.on("error", fail);
    child.on("close", (exitCode) => {
      clearTimeout(timer);
      done({ exitCode, timedOut, tail });
    });
  });
}

async function findReports(o: Options): Promise<string[]> {
  const out: string[] = [];
  for await (const f of glob(o.reports, { cwd: o.cwd, exclude: (name) => String(name).split(/[\\/]/).includes("node_modules") })) {
    const path = resolve(o.cwd, f);
    if ((await stat(path)).isFile()) out.push(path);
  }
  return out.sort();
}

export async function hunt(o: Options): Promise<Result> {
  // Old reports are deleted before each run, or a run that crashed would be
  // credited with the last one's results. Only .xml, in case the glob is wide.
  const wrong = (await findReports(o)).find((f) => !f.endsWith(".xml"));
  if (wrong) throw new Error(`"${o.reports}" also matches ${wrong}; reports must be .xml files`);

  const all: TestCase[][] = [];
  const runs: RunInfo[] = [];
  const lostRuns: number[] = [];
  for (let run = 1; run <= o.runs; run++) {
    for (const f of await findReports(o)) await rm(f);
    const start = performance.now();
    const { exitCode, timedOut, tail } = await execute(o, run);
    const seconds = (performance.now() - start) / 1000;
    const cases: TestCase[] = [];
    for (const f of await findReports(o)) {
      try {
        cases.push(...parseJUnit(await readFile(f, "utf8")));
      } catch (e) {
        o.log(`run ${run}: cannot read ${f}: ${(e as Error).message}`);
      }
    }
    const failures = cases.filter((c) => c.outcome === "fail").length;
    runs.push({ exitCode, timedOut, seconds, tests: cases.length, failures });
    all.push(cases);
    if (cases.length === 0) {
      lostRuns.push(run);
      o.log(`run ${run}/${o.runs}: no report (${timedOut ? `stopped after ${o.timeoutMs / 1000}s` : `exit code ${exitCode}`})`);
      if (run === 1) {
        throw new Error(`The first run wrote no JUnit report matching "${o.reports}". End of its output:\n${tail.trim()}`);
      }
      continue;
    }
    o.log(`run ${run}/${o.runs}: ${cases.length} tests, ${failures} failed (${seconds.toFixed(1)}s)`);
  }
  return { runs, tests: analyze(all), lostRuns };
}
