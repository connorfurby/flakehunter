// Turns the results of many runs into a verdict for each test.

import type { TestCase } from "./junit.ts";

export type Verdict = "stable" | "flaky" | "broken" | "skipped";

export interface TestReport {
  id: string;
  verdict: Verdict;
  passes: number;
  failures: number;
  /** Runs, numbered from 1, in which it failed. */
  failedRuns: number[];
  failureRate: number;
  /** 95% confidence interval for the true failure rate. */
  interval: [number, number];
  /** Different failure messages, most common first. */
  messages: { text: string; count: number }[];
  /** Total time across runs divided by results. */
  meanSeconds: number;
}

/**
 * The Wilson score interval. The textbook p ± 1.96·√(p(1-p)/n) collapses to
 * zero width at p = 0, claiming that 10 passes out of 10 prove a test can
 * never fail. Wilson correctly says the rate could still be as high as 28%.
 */
export function wilson(failures: number, n: number, z = 1.96): [number, number] {
  if (n === 0) return [0, 1];
  const p = failures / n;
  const scale = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / scale;
  const half = (z / scale) * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [failures === 0 ? 0 : Math.max(0, centre - half), failures === n ? 1 : Math.min(1, centre + half)];
}

/** Runs needed to see at least one failure of a test that fails at `rate`. */
export function runsNeeded(rate: number, confidence = 0.95): number {
  return Math.ceil(Math.log(1 - confidence) / Math.log(1 - rate));
}

/** The smallest failure rate that `runs` runs would very likely have caught. */
export function detectableRate(runs: number, confidence = 0.95): number {
  return 1 - Math.pow(1 - confidence, 1 / runs);
}

/** Mask what changes on every run, so that equal failures count as equal. */
export function normalizeMessage(s: string): string {
  const first = s.trim().split("\n")[0] ?? "";
  return first
    .replace(/0x[0-9a-f]+/gi, "0x…")
    .replace(/\d{4}-\d\d-\d\d[T ][\d:.]+Z?/g, "<time>")
    .replace(/\d+(\.\d+)?/g, "N")
    .slice(0, 200);
}

export function analyze(runs: TestCase[][]): TestReport[] {
  const tests = new Map<string, { results: { run: number; test: TestCase }[] }>();
  runs.forEach((cases, i) => {
    for (const test of cases) {
      const t = tests.get(test.id) ?? { results: [] };
      t.results.push({ run: i + 1, test });
      tests.set(test.id, t);
    }
  });
  const order: Record<Verdict, number> = { flaky: 0, broken: 1, skipped: 2, stable: 3 };
  return [...tests]
    .map(([id, { results }]): TestReport => {
      const failed = results.filter((r) => r.test.outcome === "fail");
      const passes = results.filter((r) => r.test.outcome === "pass").length;
      const n = passes + failed.length;
      const groups = new Map<string, { text: string; count: number }>();
      for (const { test } of failed) {
        const key = normalizeMessage(test.message);
        const g = groups.get(key) ?? { text: test.message.trim().split("\n")[0]?.slice(0, 300) ?? "", count: 0 };
        g.count++;
        groups.set(key, g);
      }
      return {
        id,
        verdict: n === 0 ? "skipped" : failed.length === 0 ? "stable" : passes === 0 ? "broken" : "flaky",
        passes,
        failures: failed.length,
        failedRuns: failed.map((r) => r.run),
        failureRate: n ? failed.length / n : 0,
        interval: wilson(failed.length, n),
        messages: [...groups.values()].sort((a, b) => b.count - a.count),
        meanSeconds: results.reduce((s, r) => s + r.test.seconds, 0) / results.length,
      };
    })
    .sort((a, b) => order[a.verdict] - order[b.verdict] || b.failureRate - a.failureRate || a.id.localeCompare(b.id));
}
