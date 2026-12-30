// Score Firstfault's rules on the seeded refund-desk runs (samples/desk-runs.json),
// using what was seeded (bench/seeded/labels.json) only after the check has run.
//
//   node bench/seeded/score.ts
import { readFile } from "node:fs/promises";
import { checkRuns } from "../../src/check.ts";
import { convert, parseInput } from "../../src/formats.ts";
import { TrajectDb } from "../../src/trajectdb.ts";

interface LabelRun {
  runId: string;
  scenario: string;
  failed: boolean;
  fault: string | null;
  firstWrongStep: number | null;
  visibleIn: "structure" | "content" | null;
}

const db = new TrajectDb(process.env["TRAJECTDB_URL"] ?? "http://127.0.0.1:4318");
if (!(await db.healthy())) throw new Error(`No TrajectDB at ${db.baseUrl}.`);

const converted = convert(parseInput(await readFile("samples/desk-runs.json", "utf8")));
await db.ingest(converted.spans);
const findings = await checkRuns(db, converted.runIds, { useStoredRuns: false, useMemory: false });
const labels = (JSON.parse(await readFile("bench/seeded/labels.json", "utf8")) as { runs: LabelRun[] }).runs;
const byId = new Map(findings.map((finding) => [finding.runId, finding]));

let caught = 0;
let exact = 0;
let falseAlarms = 0;
const faulty = labels.filter((label) => label.failed);
const clean = labels.filter((label) => !label.failed);

console.log("run                                   seeded fault                                         Firstfault");
for (const label of labels) {
  const finding = byId.get(label.runId);
  if (!finding) continue;
  const said = finding.verdict === "FAILED" ? `FAILED at step ${finding.firstWrongStep?.position ?? "?"}` : finding.verdict;
  let mark = "";
  if (label.failed && finding.verdict === "FAILED") {
    caught++;
    if (finding.firstWrongStep?.position === label.firstWrongStep) {
      exact++;
      mark = "right step";
    } else mark = `wrong step (seeded at ${label.firstWrongStep})`;
  } else if (label.failed) mark = label.visibleIn === "content" ? "missed (not visible in what Omega records)" : "MISSED";
  else if (finding.verdict === "FAILED") {
    falseAlarms++;
    mark = "FALSE ALARM";
  }
  console.log(`${label.scenario.padEnd(37)} ${(label.fault ?? "none").padEnd(52)} ${said.padEnd(20)} ${mark}`);
}

const visible = faulty.filter((label) => label.visibleIn === "structure").length;
console.log(`\n${labels.length} runs: ${faulty.length} with a seeded fault, ${clean.length} without.`);
console.log(`Faults caught: ${caught} of ${faulty.length} (${visible} of the ${faulty.length} leave a mark in what Omega records).`);
console.log(`Right step among those caught: ${exact} of ${caught}.`);
console.log(`False alarms on runs with no fault: ${falseAlarms} of ${clean.length}.`);
