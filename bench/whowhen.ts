// Who&When benchmark: 184 failed multi-agent runs where people labelled the step
// that caused the failure (Zhang et al., ICML 2025, MIT licence).
//
// Each run is loaded into TrajectDB without its answer fields, read back, and given
// to the investigator, which is told only that the run failed. Its named step is then
// compared with the label. Results are appended to a JSONL file, one line per run, so
// an interrupted benchmark carries on where it stopped.
//
//   node bench/whowhen.ts run   --dir "vendor/who-and-when/Who&When" --model google:gemini-3.5-flash [--limit 12]
//   node bench/whowhen.ts score --model google:gemini-3.5-flash
import { existsSync } from "node:fs";
import { appendFile, mkdir, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { convert } from "../src/formats.ts";
import { investigate } from "../src/investigate.ts";
import { loadRuns } from "../src/runs.ts";
import { store } from "../src/store.ts";
import { TrajectDb } from "../src/trajectdb.ts";

interface ResultLine {
  runId: string;
  subset: string;
  steps: number;
  labelIndex: number;
  labelActor: string;
  predictedIndex: number | null;
  predictedActor: string;
  verified: boolean;
  confidence: number;
  attempts: number;
  tokensIn?: number;
  tokensOut?: number;
  model: string;
  error: string;
  cause: string;
  quotes?: { step: number; quote: string }[];
  problems?: string[];
}

const flag = (name: string, fallback?: string): string => {
  const at = process.argv.indexOf(name);
  if (at !== -1 && process.argv[at + 1] !== undefined) return process.argv[at + 1]!;
  if (fallback !== undefined) return fallback;
  throw new Error(`${name} is required.`);
};

const resultsPath = (model: string): string => join("bench", "results", `whowhen-${model.replace(/[^A-Za-z0-9.-]+/g, "_")}.jsonl`);

const readResults = async (path: string): Promise<ResultLine[]> => {
  if (!existsSync(path)) return [];
  const raw = await readFile(path, "utf8");
  return raw.split("\n").filter((line) => line.trim() !== "").map((line) => JSON.parse(line) as ResultLine);
};

const sameActor = (label: string, predicted: string): boolean => {
  const norm = (value: string): string => value.toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]+/g, "");
  return norm(label) !== "" && norm(label) === norm(predicted);
};

const SUBSETS: [string, string][] = [["Hand-Crafted", "hc"], ["Algorithm-Generated", "ag"]];

const run = async (): Promise<void> => {
  const dir = flag("--dir");
  const model = flag("--model");
  const limit = Number(flag("--limit", "0"));
  const budgetChars = Number(flag("--budget", "200000"));
  const db = new TrajectDb(process.env["TRAJECTDB_URL"] ?? "http://127.0.0.1:4318");
  if (!(await db.healthy())) throw new Error(`No TrajectDB at ${db.baseUrl}.`);
  await mkdir(join("bench", "results"), { recursive: true });
  const path = resultsPath(model);
  const done = new Set((await readResults(path)).filter((line) => line.error === "").map((line) => line.runId));

  for (const [folder, tag] of SUBSETS) {
    const files = (await readdir(join(dir, folder))).filter((name) => name.endsWith(".json")).sort((a, b) => parseInt(a) - parseInt(b));
    const chosen = limit > 0 ? files.slice(0, limit) : files;
    for (const file of chosen) {
      const runId = `ww-${tag}-${file.replace(".json", "")}`;
      if (done.has(runId)) continue;
      const log = JSON.parse(await readFile(join(dir, folder, file), "utf8")) as Record<string, unknown>;
      const converted = convert([{ ...log, trace_id: runId }], "whowhen");
      const label = converted.labels.get(runId);
      if (!label || label.stepIndex === undefined) continue;
      const stored = await store(db, converted);
      const [loaded] = await loadRuns(db, [stored.runIds[0] ?? runId]);
      if (!loaded) continue;

      const started = Date.now();
      const found = await investigate(loaded, {
        model, knownFailed: true, mustLocate: true, budgetChars, signals: [], split: null,
        onRetry: (note) => console.log(`     ${runId}: ${note}`)
      });
      const position = found.proposal?.firstWrongStep ?? null;
      const step = position === null ? undefined : loaded.steps.find((candidate) => candidate.position === position);
      const line: ResultLine = {
        runId,
        subset: tag,
        steps: loaded.steps.length,
        labelIndex: label.stepIndex,
        labelActor: label.actor ?? "",
        predictedIndex: step ? step.position - 1 : null,
        predictedActor: step?.actor ?? "",
        verified: found.verified,
        confidence: found.proposal?.confidence ?? 0,
        attempts: found.attempts,
        tokensIn: found.tokens.input,
        tokensOut: found.tokens.output,
        model,
        error: found.error,
        cause: found.proposal?.cause ?? "",
        quotes: (found.proposal?.evidence ?? []).map((item) => ({ step: item.step, quote: item.quote.slice(0, 240) })),
        problems: found.problems
      };
      await appendFile(path, `${JSON.stringify(line)}\n`);
      const mark = line.error !== "" ? "ERR " : line.predictedIndex === line.labelIndex ? "HIT " : "miss";
      console.log(`${mark} ${runId.padEnd(10)} label ${String(line.labelIndex).padStart(3)} (${line.labelActor})  said ${String(line.predictedIndex).padStart(4)} (${line.predictedActor})  ${line.verified ? "quote ok" : "quote not found"}  ${Math.round((Date.now() - started) / 1000)}s${line.error ? `  ${line.error.slice(0, 120)}` : ""}`);
      if (line.error !== "" && /quota|exceeded|limit/i.test(line.error)) {
        console.log("Stopping: the model's quota is used up. Run the same command again later to carry on.");
        return;
      }
    }
  }
};

const pct = (hit: number, total: number): string => (total === 0 ? "n/a" : `${((100 * hit) / total).toFixed(1)}% (${hit} of ${total})`);

/** The first ten logs of each subset were read while the instructions were written. */
const DEV_PER_SUBSET = 10;
const isDev = (line: ResultLine): boolean => Number(line.runId.split("-").pop()) <= DEV_PER_SUBSET;

const score = async (): Promise<void> => {
  const model = flag("--model");
  const latest = new Map<string, ResultLine>();
  for (const line of await readResults(resultsPath(model))) if (line.error === "") latest.set(line.runId, line);
  const all = [...latest.values()];
  console.log(`Who&When, ${model}: ${all.length} runs answered`);
  console.log(`The first ${DEV_PER_SUBSET} logs of each subset were read while the instructions were written; "held out" leaves them out.`);

  const report = (name: string, rows: ResultLine[], withTolerance: boolean): void => {
    if (rows.length === 0) return;
    const stepHits = rows.filter((line) => line.predictedIndex === line.labelIndex).length;
    const actorHits = rows.filter((line) => sameActor(line.labelActor, line.predictedActor)).length;
    const verified = rows.filter((line) => line.verified);
    const verifiedHits = verified.filter((line) => line.predictedIndex === line.labelIndex).length;
    console.log(`\n${name} (${rows.length} runs)`);
    console.log(`  exact step:        ${pct(stepHits, rows.length)}`);
    console.log(`  responsible agent: ${pct(actorHits, rows.length)}`);
    console.log(`  quote checked out: ${pct(verified.length, rows.length)}; exact step among those: ${pct(verifiedHits, verified.length)}`);
    if (withTolerance) {
      const within = (k: number): number => rows.filter((line) => line.predictedIndex !== null && Math.abs(line.predictedIndex - line.labelIndex) <= k).length;
      console.log(`  within 1 / 2 / 5 steps: ${pct(within(1), rows.length)} / ${pct(within(2), rows.length)} / ${pct(within(5), rows.length)}`);
    }
  };

  const heldOut = all.filter((line) => !isDev(line));
  report("Held out, algorithm-generated systems", heldOut.filter((line) => line.subset === "ag"), false);
  report("Held out, hand-crafted systems", heldOut.filter((line) => line.subset === "hc"), true);
  report("Held out, both", heldOut, false);
  report("All runs, algorithm-generated systems", all.filter((line) => line.subset === "ag"), false);
  report("All runs, hand-crafted systems", all.filter((line) => line.subset === "hc"), true);
  report("All runs, both", all, false);
};

const command = process.argv[2];
if (command === "run") await run();
else if (command === "score") await score();
else console.log("Usage: node bench/whowhen.ts run|score --model <vendor:model> [--dir <Who&When folder>] [--limit N]");
