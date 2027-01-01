// Stands in for a test runner. Results depend only on the run number, so the
// tests of flakehunter are not themselves flaky.
import { writeFileSync } from "node:fs";
const run = Number(process.env.FLAKEHUNTER_RUN);
if (process.argv[2] === "crash" && run === 2) process.exit(139);
if (process.argv[2] === "hang" && run === 2) setInterval(() => {}, 1000);
else {
  const c = (name, bad) => `<testcase classname="suite" name="${name}" time="0.5">${bad ? `<failure message="took ${run * 17} ms, limit 10"/>` : ""}</testcase>`;
  writeFileSync("junit.xml", `<testsuites><testsuite name="s">${c("steady", false)}${c("sometimes", run % 3 === 0)}${c("always", process.argv[2] === "broken")}</testsuite></testsuites>`);
  process.exit(run % 3 === 0 ? 1 : 0);
}
