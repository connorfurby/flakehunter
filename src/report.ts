import { detectableRate, runsNeeded, type TestReport } from "./analyze.ts";
import type { Result } from "./hunt.ts";

const pct = (x: number) => `${(x * 100).toFixed(x > 0 && x < 0.1 ? 1 : 0)}%`;

// Test names come from the code under test, so they must not be able to break
// out of a table cell or inject HTML into the summary.
const cell = (s: string) =>
  s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c] ?? c).replace(/([|`*_[\]\\])/g, "\\$1").replace(/\s+/g, " ").slice(0, 300);

export const flaky = (r: Result): TestReport[] => r.tests.filter((t) => t.verdict === "flaky");
export const broken = (r: Result): TestReport[] => r.tests.filter((t) => t.verdict === "broken");

export function markdown(r: Result): string {
  const f = flaky(r);
  const b = broken(r);
  const good = r.runs.length - r.lostRuns.length;
  const out = [`## ${f.length ? `🎲 ${f.length} flaky test${f.length > 1 ? "s" : ""}` : "✅ No flaky tests found"}`, ""];
  if (f.length) {
    out.push("| Test | Failed | True rate (95% CI) | Failed in runs | Most common error |", "|---|---|---|---|---|");
    for (const t of f) {
      const runs = t.failedRuns.length > 8 ? `${t.failedRuns.slice(0, 8).join(", ")}, …` : t.failedRuns.join(", ");
      const kinds = t.messages.length > 1 ? ` (+${t.messages.length - 1} other kinds)` : "";
      out.push(`| ${cell(t.id)} | ${t.failures} of ${t.passes + t.failures} | ${pct(t.interval[0])} to ${pct(t.interval[1])} | ${runs} | ${cell(t.messages[0]?.text ?? "")}${kinds} |`);
    }
    out.push("");
  }
  if (b.length) {
    out.push(`**${b.length} test${b.length > 1 ? "s" : ""} failed every time.** Broken, not flaky:`, "", ...b.map((t) => `- ${cell(t.id)}: ${cell(t.messages[0]?.text ?? "")}`), "");
  }
  if (r.lostRuns.length) out.push(`⚠️ Runs ${r.lostRuns.join(", ")} ended without a report (a crash or a timeout), so they are not counted above.`, "");
  const counted = r.tests.filter((t) => t.verdict !== "skipped").length;
  out.push(
    `${counted} tests, ${good} runs, ${r.runs.reduce((s, x) => s + x.seconds, 0).toFixed(0)}s. ` +
      `This many runs catches a test that fails ${pct(detectableRate(good))} of the time or more, with 95% confidence. ` +
      `Catching a 1% flake takes ${runsNeeded(0.01)}.`,
  );
  return out.join("\n") + "\n";
}

export function text(r: Result): string {
  const out: string[] = [""];
  for (const t of [...flaky(r), ...broken(r)]) {
    out.push(`${t.verdict.toUpperCase()}  ${t.id}`);
    out.push(`       failed ${t.failures} of ${t.passes + t.failures}; true rate ${pct(t.interval[0])} to ${pct(t.interval[1])}; runs ${t.failedRuns.join(", ")}`);
    for (const m of t.messages.slice(0, 3)) out.push(`       ${m.count}x ${m.text}`);
  }
  const good = r.runs.length - r.lostRuns.length;
  const lost = r.lostRuns.length ? `, ${r.lostRuns.length} runs without a report` : "";
  out.push(`${flaky(r).length} flaky, ${broken(r).length} broken, ${r.tests.filter((t) => t.verdict === "stable").length} stable${lost}`);
  out.push(`${good} runs would catch a flake of ${pct(detectableRate(good))} or more, 95% of the time`);
  return out.join("\n") + "\n";
}
