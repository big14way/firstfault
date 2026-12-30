// Control runs for the reader: does it call a good run failed only because its instructions read differently?
//
// When a run's recorded instructions are not the ones good runs ran under, the reader is shown
// both. In the recorded packs every run with different instructions is a faulty one, so they
// cannot show whether the reader leaves a harmless rewording alone. This makes the missing case:
// a copy of a good run, under new ids, whose instructions are reworded without changing what
// they ask for (bench/seeded/reword.ts), checked together with the pack's recorded runs. Only
// the copy is read by the model; the recorded runs are there as its good runs.
//
//   node bench/seeded/controls.ts --pack refund|trip --index N [--model <vendor:model>]
//   node bench/seeded/controls.ts --pack refund|trip --summary [--model <vendor:model>]
//
// One control per call, each in an EMPTY TrajectDB, so that a copy never changes which
// instructions count as the usual ones: scripts/controls.sh does the whole round. Each call adds
// one line to bench/results/seeded-<pack>-controls-<model>.jsonl and skips a control already
// there. Without --model it shows what the rules alone make of the control.
//
// Exit codes: 0 read or already read, 3 no control with that index, 4 the model could not be asked.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { appendFile, readFile } from "node:fs/promises";
import { checkRuns } from "../../src/check.ts";
import { convert, parseInput } from "../../src/formats.ts";
import { TrajectDb } from "../../src/trajectdb.ts";
import { reword } from "./reword.ts";

interface LabelRun {
  scenario: string;
  failed: boolean;
  rich: { runId: string };
}

interface ControlLine {
  pack: string;
  index: number;
  scenario: string;
  copyOf: string;
  runId: string;
  model: string;
  verdict: string;
  decidedBy: string;
  cause: string;
  requests: number;
  tokensIn: number;
  tokensOut: number;
}

const flag = (name: string, fallback: string): string => {
  const at = process.argv.indexOf(name);
  return at !== -1 && process.argv[at + 1] !== undefined ? process.argv[at + 1]! : fallback;
};

const pack = flag("--pack", "refund");
const model = flag("--model", "");
const path = `bench/results/seeded-${pack}-controls-${(model || "rules").replace(/[^A-Za-z0-9.-]+/g, "_")}.jsonl`;
const done: ControlLine[] = existsSync(path)
  ? (await readFile(path, "utf8")).split("\n").filter((line) => line.trim() !== "").map((line) => JSON.parse(line) as ControlLine)
  : [];

const labels = (JSON.parse(await readFile(`bench/seeded/${pack}-labels.json`, "utf8")) as { runs: LabelRun[] }).runs;
const good = labels.filter((label) => !label.failed && label.scenario.startsWith("good-"));

if (process.argv.includes("--summary")) {
  const count = (verdict: string): number => done.filter((line) => line.verdict === verdict).length;
  console.log(`${pack} pack, ${model === "" ? "rules only" : `rules + ${model}`}: ${done.length} of ${good.length} good runs read again with reworded instructions.`);
  console.log(`Called failed: ${count("FAILED")}. Unsure: ${count("UNSURE")}. Clean: ${count("CLEAN")}.`);
  for (const line of done.filter((one) => one.verdict !== "CLEAN")) console.log(`  ${line.scenario}  ${line.verdict}  ${line.cause}`);
  process.exit(0);
}

const index = Number(flag("--index", "0"));
const original = good[index];
if (original === undefined) {
  console.log(`No control ${index}: the ${pack} pack has ${good.length} good runs.`);
  process.exit(3);
}
if (done.some((line) => line.index === index)) {
  console.log(`control ${index} (${original.scenario}): already read`);
  process.exit(0);
}

const db = new TrajectDb(process.env["TRAJECTDB_URL"] ?? "http://127.0.0.1:4318");
if (!(await db.healthy())) throw new Error(`No TrajectDB at ${db.baseUrl}.`);

const spans = (JSON.parse(await readFile(`samples/${pack}-rich.json`, "utf8")) as { spans: Record<string, unknown>[] }).spans;
const ID_FIELDS = ["trace_id", "span_id", "parent_span_id", "session_id"];
const renamed = (id: string): string => createHash("sha256").update(`control:${id}`).digest("hex").slice(0, id.length);
const INSTRUCTIONS = "gen_ai.system_instructions";

let reworded = 0;
const copy = spans.filter((span) => span["trace_id"] === original.rich.runId).map((span) => {
  const out: Record<string, unknown> = { ...span };
  for (const field of ID_FIELDS) if (typeof out[field] === "string" && out[field] !== "") out[field] = renamed(out[field] as string);
  const attributes = span["attributes"] as Record<string, unknown> | undefined;
  const given = attributes?.[INSTRUCTIONS];
  if (attributes && typeof given === "string") {
    const other = reword(given);
    if (other !== given) reworded++;
    out["attributes"] = { ...attributes, [INSTRUCTIONS]: other };
  }
  return out;
});
if (copy.length === 0 || reworded === 0) throw new Error(`Could not make control ${index}: the run or its recorded instructions were not found, or no rewording applied.`);

const converted = convert(parseInput(JSON.stringify({ spans: [...spans, ...copy] })));
await db.ingest(converted.spans);
const controlId = renamed(original.rich.runId);
const finding = (await checkRuns(db, converted.runIds, {
  useStoredRuns: false,
  useMemory: false,
  ...(model !== "" ? { model, readOnly: [controlId] } : {}),
  onProgress: (note) => { if (/retry|could not/.test(note)) console.log(`   ${note}`); }
})).find((one) => one.runId === controlId);
if (!finding) throw new Error(`Control ${index} was not checked.`);
if (finding.modelError) {
  console.log(`control ${index} (${original.scenario}): the model could not be asked (${finding.modelError}). Run this again later.`);
  process.exit(4);
}
// A control is only a control if the check saw its instructions as different from the good runs'.
if (!finding.instructionsDiffer) throw new Error(`Control ${index}: the check did not see different instructions, so this is not a test of anything.`);

const line: ControlLine = {
  pack,
  index,
  scenario: original.scenario,
  copyOf: original.rich.runId,
  runId: controlId,
  model: model || "rules",
  verdict: finding.verdict,
  decidedBy: finding.decidedBy,
  cause: finding.cause,
  requests: finding.modelUse?.requests ?? 0,
  tokensIn: finding.modelUse?.input ?? 0,
  tokensOut: finding.modelUse?.output ?? 0
};
await appendFile(path, `${JSON.stringify(line)}\n`);
console.log(`control ${index} (${original.scenario}): ${finding.verdict}${finding.verdict === "CLEAN" ? "" : `  ${finding.cause}`}`);
