import assert from "node:assert/strict";
import { test } from "node:test";
import { analyze, detectableRate, normalizeMessage, runsNeeded, wilson } from "../src/analyze.ts";
import { parseJUnit, type TestCase } from "../src/junit.ts";
import { markdown } from "../src/report.ts";

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.001, `${a} is not ${b}`);

test("reads nested suites, single tests and every outcome", () => {
  const got = parseJUnit(`<?xml version="1.0"?><testsuites><testsuite name="a" file="a.test.ts">
    <testsuite><testcase name="one" classname="A" time="0.25"/></testsuite>
    <testcase name="two &amp; &lt;three&gt;"><failure>line one
line two</failure></testcase>
    <testcase name="e"><error type="TypeError"/></testcase>
    <testcase name="s"><skipped/></testcase>
    <testcase name="s"/></testsuite></testsuites>`);
  assert.deepEqual(got.map((t) => [t.id, t.outcome]), [
    ["a.test.ts › A › one", "pass"],
    ["a.test.ts › two & <three>", "fail"],
    ["a.test.ts › e", "fail"],
    ["a.test.ts › s", "skip"],
    ["a.test.ts › s (#2)", "pass"],
  ]);
  assert.equal(got[0]!.seconds, 0.25);
  assert.match(got[1]!.message, /^line one/);
  assert.equal(got[2]!.message, "TypeError");
  assert.equal(parseJUnit(`<testsuite><testcase name="x"/></testsuite>`).length, 1);
  assert.throws(() => parseJUnit("<html></html>"), /not a JUnit/);
  assert.throws(() => parseJUnit("<testsuite><testcase>"));
});

test("statistics match published values", () => {
  const [lo, hi] = wilson(3, 10);
  near(lo, 0.108);
  near(hi, 0.603);
  assert.equal(wilson(0, 10)[0], 0);
  near(wilson(0, 10)[1], 0.278);
  assert.equal(wilson(10, 10)[1], 1);
  assert.equal(runsNeeded(0.05), 59);
  assert.equal(runsNeeded(0.01), 299);
  near(detectableRate(59), 0.0495);
});

test("classifies tests and groups failures that differ only in numbers", () => {
  const c = (id: string, outcome: TestCase["outcome"], message = ""): TestCase => ({ id, outcome, message, seconds: 1 });
  const got = analyze([
    [c("ok", "pass"), c("flaky", "fail", "got 12 at 0xff"), c("bad", "fail", "x"), c("skip", "skip")],
    [c("ok", "pass"), c("flaky", "fail", "got 99 at 0xab"), c("bad", "fail", "x"), c("skip", "skip")],
    [c("ok", "pass"), c("flaky", "pass"), c("bad", "fail", "y")],
  ]);
  assert.deepEqual(got.map((t) => [t.id, t.verdict]), [["flaky", "flaky"], ["bad", "broken"], ["skip", "skipped"], ["ok", "stable"]]);
  assert.deepEqual(got[0]!.failedRuns, [1, 2]);
  assert.deepEqual(got[0]!.messages, [{ text: "got 12 at 0xff", count: 2 }]);
  assert.equal(got[1]!.messages.length, 2);
  assert.equal(normalizeMessage("at 2024-01-02T03:04:05.678Z\nmore"), "at <time>");
});

test("test names cannot break the summary", () => {
  const evil = { id: "a | b <img src=x>", message: "`x`\n| y", seconds: 0 };
  const md = markdown({ runs: [], lostRuns: [], tests: analyze([[{ ...evil, outcome: "fail" }], [{ ...evil, outcome: "pass" }]]) });
  assert.ok(md.includes("a \\| b &lt;img src=x&gt;") && !md.includes("<img"));
});
