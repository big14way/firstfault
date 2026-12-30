// Score Firstfault on the seeded runs of one agent pack, in one of the two recordings.
// What was seeded (bench/seeded/<pack>-labels.json) is read only after the check has run.
//
//   node bench/seeded/score.ts --pack refund|trip --shape thin|rich [--model <vendor:model>] [--tag <word>]
//
// --tag adds a word to the result file's name, so a later run does not replace an earlier one.
import { readFile, writeFile } from "node:fs/promises";
import { checkRuns } from "../../src/check.ts";
import { modelUseLine } from "../../src/report.ts";
import { convert, parseInput } from "../../src/formats.ts";
import { TrajectDb } from "../../src/trajectdb.ts";

interface Recording {
  runId: string;
  firstWrongStep: number | null;
}

interface LabelRun {
  scenario: string;
  failed: boolean;
  fault: string | null;
  visibleIn: "structure" | "content" | null;
  thin: Recording;
  rich: Recording;
}

const flag = (name: string, fallback: string): string => {
  const at = process.argv.indexOf(name);
  return at !== -1 && process.argv[at + 1] !== undefined ? process.argv[at + 1]! : fallback;
};

const pack = flag("--pack", "refund");
const shape = flag("--shape", "thin") as "thin" | "rich";
const model = flag("--model", "");
const tag = flag("--tag", "");

const db = new TrajectDb(process.env["TRAJECTDB_URL"] ?? "http://127.0.0.1:4318");
if (!(await db.healthy())) throw new Error(`No TrajectDB at ${db.baseUrl}.`);

const converted = convert(parseInput(await readFile(`samples/${pack}-${shape}.json`, "utf8")));
await db.ingest(converted.spans);
const findings = await checkRuns(db, converted.runIds, {
  useStoredRuns: false,
  useMemory: false,
  ...(model !== "" ? { model } : {}),
  onProgress: (note) => { if (/retry|could not/.test(note)) console.log(`   ${note}`); }
});
const unasked = findings.filter((finding) => finding.modelError).length;
if (unasked > 0) throw new Error(`The model could not be asked for ${unasked} of ${findings.length} runs (quota or outage). Nothing was scored; run this again later.`);
const labels = (JSON.parse(await readFile(`bench/seeded/${pack}-labels.json`, "utf8")) as { runs: LabelRun[] }).runs;
const byId = new Map(findings.map((finding) => [finding.runId, finding]));

let caught = 0;
let exact = 0;
let falseAlarms = 0;
const faulty = labels.filter((label) => label.failed);
const clean = labels.filter((label) => !label.failed);
const lines: Record<string, unknown>[] = [];

console.log(`${pack} pack, ${shape} recording, ${model === "" ? "rules only" : `rules + ${model}`}\n`);
console.log("run                                       seeded fault                                           Firstfault");
for (const label of labels) {
  const recording = label[shape];
  const finding = byId.get(recording.runId);
  if (!finding) continue;
  const at = finding.firstWrongStep?.position ?? null;
  const said = finding.verdict === "FAILED" ? `FAILED at step ${at ?? "?"}` : finding.verdict;
  let mark = "";
  if (label.failed && finding.verdict === "FAILED") {
    caught++;
    if (recording.firstWrongStep === null) mark = "caught (the fault is a missing step, so no step to match)";
    else if (at === recording.firstWrongStep) {
      exact++;
      mark = "right step";
    } else mark = `other step (seeded at ${recording.firstWrongStep})`;
  } else if (label.failed) mark = label.visibleIn === "content" && shape === "thin" ? "missed (not in what this recording holds)" : "MISSED";
  else if (finding.verdict === "FAILED") {
    falseAlarms++;
    mark = "FALSE ALARM";
  }
  console.log(`${label.scenario.padEnd(41)} ${(label.fault ?? "none").slice(0, 54).padEnd(54)} ${said.padEnd(20)} ${mark}`);
  lines.push({ scenario: label.scenario, failed: label.failed, fault: label.fault, visibleIn: label.visibleIn, seededStep: recording.firstWrongStep, verdict: finding.verdict, step: at, decidedBy: finding.decidedBy, cause: finding.cause });
}

const withStep = faulty.filter((label) => label[shape].firstWrongStep !== null && byId.get(label[shape].runId)?.verdict === "FAILED").length;
const structural = faulty.filter((label) => label.visibleIn === "structure").length;
console.log(`\n${labels.length} runs: ${faulty.length} with a seeded fault (${structural} visible in structure, ${faulty.length - structural} only in content), ${clean.length} without.`);
console.log(`Faults caught: ${caught} of ${faulty.length}.`);
console.log(`Right step among those caught that have a step to match: ${exact} of ${withStep}.`);
console.log(`False alarms on runs with no fault: ${falseAlarms} of ${clean.length}.`);
const use = modelUseLine(findings);
if (use !== "") console.log(use);
const unsure = findings.filter((finding) => finding.verdict === "UNSURE").length;
if (unsure > 0) console.log(`Runs marked unsure, which count neither as caught nor as a false alarm: ${unsure}.`);

const out = `bench/results/seeded-${pack}-${shape}-${model === "" ? "rules" : model.replace(/[^A-Za-z0-9.-]+/g, "_")}${tag === "" ? "" : `-${tag.replace(/[^A-Za-z0-9.-]+/g, "_")}`}.json`;
await writeFile(out, `${JSON.stringify({ pack, shape, model: model || "rules", runs: labels.length, faulty: faulty.length, caught, rightStep: exact, withStep, clean: clean.length, falseAlarms, unsure, ...(use !== "" ? { modelUse: use } : {}), lines }, null, 2)}\n`);
console.log(`\nWritten to ${out}`);
