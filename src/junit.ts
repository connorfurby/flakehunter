// Reads JUnit XML, the report format nearly every test runner can write.

import { XMLParser } from "fast-xml-parser";

export type Outcome = "pass" | "fail" | "skip";
export interface TestCase {
  id: string;
  outcome: Outcome;
  message: string;
  seconds: number;
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  parseAttributeValue: false,
  parseTagValue: false,
  // Without this, a suite with one test would parse as an object, not a list.
  isArray: (name) => ["testsuite", "testcase", "failure", "error"].includes(name),
});

type Node = Record<string, unknown>;
const isNode = (v: unknown): v is Node => typeof v === "object" && v !== null;
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined ? [] : [v]);

function problem(node: Node): string {
  const first = [...list(node.failure), ...list(node.error)][0];
  if (!isNode(first)) return String(first ?? "");
  return String(first["@message"] || first["#text"] || first["@type"] || "");
}

/** Every test in a report. Throws if the text is not a JUnit report. */
export function parseJUnit(xml: string): TestCase[] {
  const root: unknown = parser.parse(xml, true);
  if (!isNode(root) || (root.testsuites === undefined && root.testsuite === undefined)) {
    throw new Error("not a JUnit XML report");
  }
  const out: TestCase[] = [];
  const seen = new Map<string, number>();
  const visit = (node: unknown, file: string): void => {
    if (!isNode(node)) return;
    const here = String(node["@file"] ?? file);
    for (const suite of list(node.testsuite)) visit(suite, here);
    for (const t of list(node.testcase)) {
      if (!isNode(t)) continue;
      // File, class and name together: names alone often repeat across files.
      const parts = [t["@file"] ?? here, t["@classname"], t["@name"]].filter(Boolean).map(String);
      let id = [...new Set(parts)].join(" › ");
      const n = (seen.get(id) ?? 0) + 1;
      seen.set(id, n);
      if (n > 1) id += ` (#${n})`; // the same test listed twice, such as table rows
      const failed = t.failure !== undefined || t.error !== undefined;
      out.push({
        id,
        outcome: failed ? "fail" : t.skipped !== undefined ? "skip" : "pass",
        message: failed ? problem(t) : "",
        seconds: Number(t["@time"]) || 0,
      });
    }
  };
  for (const s of list(root.testsuites)) visit(s, "");
  for (const s of list(root.testsuite)) visit(s, "");
  return out;
}
