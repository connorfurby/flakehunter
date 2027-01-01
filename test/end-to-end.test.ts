import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const src = (f: string) => join(import.meta.dirname, "../src", f);
const fake = join(import.meta.dirname, "fixtures/fake-tests.mjs");

function setup(entry: string, args: string[], env: Record<string, string> = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "flakehunter-"));
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GITHUB_") && k !== "NODE_TEST_CONTEXT"));
  const p = spawnSync(process.execPath, [src(entry), ...args], { cwd, encoding: "utf8", env: { ...clean, ...env } });
  return { cwd, code: p.status, out: p.stdout, err: p.stderr };
}

test("cli finds the flaky test", () => {
  const r = setup("cli.ts", ["-n", "6", "-f", "json", "--", "node", fake]);
  assert.equal(r.code, 1, r.err);
  const flaky = JSON.parse(r.out).tests.filter((t: { verdict: string }) => t.verdict === "flaky");
  assert.equal(flaky.length, 1);
  assert.deepEqual([flaky[0].id, flaky[0].failedRuns, flaky[0].messages.length], ["suite › sometimes", [3, 6], 1]);
});

test("cli passes when nothing is flaky, and separates broken tests", () => {
  assert.equal(setup("cli.ts", ["-n", "2", "--", "node", fake]).code, 0);
  const r = setup("cli.ts", ["-n", "2", "--", "node", fake, "broken"]);
  assert.equal(r.code, 1);
  assert.match(r.out, /BROKEN {2}suite › always/);
});

test("crashes and hangs are reported, not credited with old results", () => {
  for (const mode of ["crash", "hang"]) {
    const r = setup("cli.ts", ["-n", "3", "-t", "1", "-f", "json", "--", "node", fake, mode]);
    const got = JSON.parse(r.out);
    assert.deepEqual(got.lostRuns, [2], mode);
    assert.equal(got.runs[1].timedOut, mode === "hang");
    assert.equal(r.code, 1);
  }
});

test("clear errors", () => {
  assert.match(setup("cli.ts", ["--", "echo", "my output"]).err, /wrote no JUnit report[^]*my output/);
  assert.equal(setup("cli.ts", ["-n", "0", "--", "x"]).code, 2);
  const r = setup("cli.ts", ["-r", "*", "--", `touch x; exit 1`]);
  assert.equal(r.code, 2);
});

test("refuses to delete files that are not reports", () => {
  const cwd = mkdtempSync(join(tmpdir(), "flakehunter-"));
  writeFileSync(join(cwd, "precious.txt"), "keep me");
  const p = spawnSync(process.execPath, [src("cli.ts"), "-r", "*", "--", "true"], { cwd, encoding: "utf8" });
  assert.match(p.stderr, /must be \.xml/);
  assert.equal(readFileSync(join(cwd, "precious.txt"), "utf8"), "keep me");
});

test("action writes outputs, a summary and annotations", () => {
  const dir = mkdtempSync(join(tmpdir(), "flakehunter-"));
  const files = { GITHUB_OUTPUT: join(dir, "out"), GITHUB_STEP_SUMMARY: join(dir, "summary") };
  const inputs = { INPUT_COMMAND: `node ${fake}`, INPUT_RUNS: "3", INPUT_REPORTS: "**/junit*.xml", "INPUT_TIMEOUT-MINUTES": "1", "INPUT_WORKING-DIRECTORY": "." };
  const strict = setup("action.ts", [], { ...files, ...inputs, "INPUT_MAX-FLAKY": "0" });
  assert.equal(strict.code, 1);
  assert.match(strict.out, /::warning title=Flaky%3A suite › sometimes::Failed 1 of 3 runs/);
  assert.match(readFileSync(files.GITHUB_OUTPUT, "utf8"), /^flaky-count<<(end-\S+)\n1\n\1\n/);
  assert.match(readFileSync(files.GITHUB_STEP_SUMMARY, "utf8"), /1 flaky test\n/);
  assert.equal(setup("action.ts", [], { ...inputs, "INPUT_MAX-FLAKY": "1" }).code, 0);
  assert.equal(setup("action.ts", [], { ...inputs, INPUT_RUNS: "many", "INPUT_MAX-FLAKY": "1" }).code, 1);
});
