// tau-bench historical runs (Sierra, MIT licence): customer-service agents on airline
// and retail tasks, where each recorded run is known to have passed or failed.
//
// This measures the question the track asks: of the runs that really failed, how many
// does Firstfault call FAILED, and how many passing runs does it wrongly call FAILED?
// Firstfault never sees the pass/fail field; it is split off before anything is loaded.
//
//   node bench/taubench.ts run   --file vendor/tau-bench/gpt-4o-airline.json --domain airline --model google:gemini-3.5-flash --per-class 30
//   node bench/taubench.ts score --domain airline --model google:gemini-3.5-flash
import { existsSync } from "node:fs";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { checkRuns } from "../src/check.ts";
import { convert } from "../src/formats.ts";
import { store } from "../src/store.ts";
import { TrajectDb } from "../src/trajectdb.ts";

interface ResultLine {
  runId: string;
  failed: boolean;
  verdict: string;
  decidedBy: string;
  position: number | null;
  confidence: number | null;
  cause: string;
  model: string;
  /** What the second check said, when the finding rested on the investigator alone. */
  challenge?: "yes" | "no" | null;
  challengeReason?: string;
  /** The knock-down rests only on words found in the step next to the one the second check named. */
  challengeMoved?: boolean;
  effect?: string | null;
  /** What the model was asked for this run. */
  requests?: number;
  tokensIn?: number;
  tokensOut?: number;
  tokensCached?: number;
}

const flag = (name: string, fallback?: string): string => {
  const at = process.argv.indexOf(name);
  if (at !== -1 && process.argv[at + 1] !== undefined) return process.argv[at + 1]!;
  if (fallback !== undefined) return fallback;
  throw new Error(`${name} is required.`);
};

const resultsPath = (domain: string, model: string): string =>
  join("bench", "results", `taubench-${domain}-${model.replace(/[^A-Za-z0-9.-]+/g, "_")}.jsonl`);

const readResults = async (path: string): Promise<ResultLine[]> => {
  if (!existsSync(path)) return [];
  return (await readFile(path, "utf8")).split("\n").filter((line) => line.trim() !== "").map((line) => JSON.parse(line) as ResultLine);
};

/** A small fixed-seed generator, so the sample is the same on every machine. */
const shuffled = <T>(items: T[], seed: number): T[] => {
  let state = seed >>> 0;
  const next = (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
};

const run = async (): Promise<void> => {
  const file = flag("--file");
  const domain = flag("--domain");
  const model = flag("--model", "");
  const perClass = Number(flag("--per-class", "30"));
  const seed = Number(flag("--seed", "7"));
  // --skip N leaves out the first N runs of each class in the shuffled order, so a second sample shares no run with the first.
  const skip = Number(flag("--skip", "0"));
  const db = new TrajectDb(process.env["TRAJECTDB_URL"] ?? "http://127.0.0.1:4318");
  if (!(await db.healthy())) throw new Error(`No TrajectDB at ${db.baseUrl}.`);
  await mkdir(join("bench", "results"), { recursive: true });

  const all = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>[];
  const tagged: Record<string, unknown>[] = all.map((item) => ({ ...item, trace_id: `tau-${domain}-${String(item["task_id"])}`, agent_name: `${domain}-agent` }));
  const pick = (failed: boolean) => shuffled(tagged.filter((item) => (Number(item["reward"]) < 1) === failed), seed).slice(skip, skip + perClass);
  const sample = shuffled([...pick(true), ...pick(false)], seed + 1);

  const converted = convert(sample, `tau-${domain}`);
  // The id each run is stored under, which is its own unless the database already holds that id for another run.
  const storedAs = new Map((await store(db, converted)).runIds.map((id, i) => [converted.runIds[i]!, id]));
  const tag = flag("--tag", "");
  const limit = Number(flag("--limit", "0"));
  const path = resultsPath(domain, `${model || "rules"}${tag === "" ? "" : `-${tag}`}`);
  const done = new Set((await readResults(path)).map((line) => line.runId));
  let ran = 0;

  for (const runId of converted.runIds) {
    if (done.has(runId)) continue;
    const label = converted.labels.get(runId);
    if (!label || label.failed === undefined) continue;
    if (limit > 0 && ran >= limit) break;
    ran++;
    const started = Date.now();
    const [finding] = await checkRuns(db, [storedAs.get(runId) ?? runId], {
      useStoredRuns: true,
      useMemory: false,
      ...(model !== "" ? { model } : {}),
      challenge: !process.argv.includes("--no-challenge"),
      onProgress: (note) => { if (/retry|could not/.test(note)) console.log(`     ${note}`); }
    });
    if (!finding) continue;
    if (finding.modelError) {
      // Do not record a rules-only answer under the model's name.
      console.log(`not recorded ${runId}: the model could not be asked`);
      if (/daily quota/i.test(finding.modelError)) {
        console.log("Stopping: the model's quota for the day is used up. Run the same command again later to carry on.");
        return;
      }
      continue;
    }
    const line: ResultLine = {
      runId,
      failed: label.failed,
      verdict: finding.verdict,
      decidedBy: finding.decidedBy,
      position: finding.firstWrongStep?.position ?? null,
      confidence: finding.confidence,
      cause: finding.cause,
      model: model || "rules",
      challenge: finding.challenge?.stands ?? null,
      challengeReason: finding.challenge?.reason ?? "",
      challengeMoved: finding.challenge?.stands === "no" && finding.challenge.evidence.length > 0 && finding.challenge.evidence.every((item) => item.named !== undefined),
      effect: finding.challenge?.effect ?? null,
      ...(finding.modelUse ? { requests: finding.modelUse.requests, tokensIn: finding.modelUse.input, tokensOut: finding.modelUse.output, tokensCached: finding.modelUse.cached } : {})
    };
    await appendFile(path, `${JSON.stringify(line)}\n`);
    const mark = line.verdict === "FAILED" ? (line.failed ? "caught     " : "FALSE ALARM") : line.failed ? "missed     " : "passed ok  ";
    console.log(`${mark} ${runId.padEnd(24)} ${line.verdict.padEnd(7)} ${String(line.position ?? "").padStart(3)}  ${Math.round((Date.now() - started) / 1000)}s  ${line.cause.slice(0, 110)}`);
  }
};

const score = async (): Promise<void> => {
  const domain = flag("--domain");
  const model = flag("--model", "rules");
  const tag = flag("--tag", "");
  const lines = await readResults(resultsPath(domain, `${model}${tag === "" ? "" : `-${tag}`}`));
  const failed = lines.filter((line) => line.failed);
  const passed = lines.filter((line) => !line.failed);
  // A finding the second check calls a mistake of process alone is listed as unsure. Lines written
  // before that was so still say FAILED, so they are read the way they would be reported now.
  const processOnly = (line: ResultLine): boolean => line.challenge === "yes" && line.effect === "process_only";
  const reported = (line: ResultLine): string => (line.verdict === "FAILED" && processOnly(line) ? "UNSURE" : line.verdict);
  const caught = failed.filter((line) => reported(line) === "FAILED").length;
  const alarms = passed.filter((line) => reported(line) === "FAILED").length;
  const called = caught + alarms;
  console.log(`tau-bench ${domain}, ${model}: ${lines.length} runs (${failed.length} really failed, ${passed.length} really passed)`);
  console.log(`  failures caught:        ${caught} of ${failed.length}`);
  console.log(`  false alarms:           ${alarms} of ${passed.length} passing runs`);
  console.log(`  when it says FAILED it is right: ${called === 0 ? "n/a" : `${caught} of ${called}`}`);
  console.log(`  unsure (not reported):  ${lines.filter((line) => reported(line) === "UNSURE").length}`);
  const counted = lines.filter((line) => (line.tokensIn ?? 0) + (line.tokensOut ?? 0) > 0);
  if (counted.length > 0) {
    const sum = (pick: (line: ResultLine) => number | undefined): number => counted.reduce((total, line) => total + (pick(line) ?? 0), 0);
    const n = (value: number): string => Math.round(value).toLocaleString("en-US");
    console.log(`  model use, ${counted.length} runs:   ${n(sum((line) => line.requests))} requests, ${n(sum((line) => line.tokensIn))} tokens read (${n(sum((line) => line.tokensCached))} from cache), ${n(sum((line) => line.tokensOut))} written; a run: ${n(sum((line) => line.tokensIn) / counted.length)} read, ${n(sum((line) => line.tokensOut) / counted.length)} written`);
  }
  const knocked = lines.filter((line) => line.challenge === "no");
  if (lines.some((line) => line.challenge)) {
    // The same run read three ways, so the choice between them can be made on the tuning split.
    const point = (name: string, calls: (line: ResultLine) => boolean): void => {
      const hit = failed.filter(calls).length;
      const alarm = passed.filter(calls).length;
      console.log(`  ${name.padEnd(46)} caught ${hit} of ${failed.length}, false alarms ${alarm} of ${passed.length}, right when it says FAILED ${hit + alarm === 0 ? "n/a" : `${hit} of ${hit + alarm}`}`);
    };
    console.log("  read three ways");
    point("rules + reader, no second check", (line) => line.verdict === "FAILED" || line.challenge === "no" || processOnly(line));
    point("with the second check, process-only counted", (line) => line.verdict === "FAILED" || processOnly(line));
    point("with the second check, as reported", (line) => reported(line) === "FAILED");
    console.log(`  second check: knocked down ${knocked.length} findings (${knocked.filter((line) => !line.failed).length} on passing runs, ${knocked.filter((line) => line.failed).length} on runs that really failed), let ${lines.filter((line) => line.challenge === "yes").length} stand`);
    const moved = knocked.filter((line) => line.challengeMoved);
    if (lines.some((line) => line.challengeMoved !== undefined)) console.log(`  of those, resting only on words from the step next to the one the second check named: ${moved.length} (${moved.filter((line) => !line.failed).length} on passing runs, ${moved.filter((line) => line.failed).length} on runs that really failed)`);
  }
};

const USAGE = "Usage: node bench/taubench.ts run|score --domain airline|retail [--file <json>] [--model <vendor:model>] [--tag <name>] [--per-class N]";
const command = process.argv[2];
try {
  if (command === "run") await run();
  else if (command === "score") await score();
  else console.log(USAGE);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  console.error(USAGE);
  process.exit(2);
}
