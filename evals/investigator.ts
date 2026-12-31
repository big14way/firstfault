// Omega evals on Firstfault's own investigator agent.
//
// Each case is one recorded run whose fault we know because we seeded it (bench/seeded). Omega
// runs the investigator on the run and Omega's judges score the answer:
//   says-failed / no-false-alarm   did it call the run the right way
//   right-step                     did it name the seeded step
//   no-failed-turn                 the investigator's own trace holds no failed run event
// One more check is ours, because it needs the record: is every quote really in the step it names.
//
// The investigator's runs are traced into TrajectDB by Omega like any other agent's, and each
// judge result is stored there as a score on that trace. So the question "which of the
// investigator's own runs went wrong" is one query, printed at the end.
//
//   set -a; . ./.env; set +a
//   node evals/investigator.ts --pack refund|trip [--model google:gemini-3.1-flash-lite] [--limit N] [--tag name]
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { agent, createOmega, createProviderFromModel, flushDefaultTrajectDbEgress } from "@future-agi/omega-core";
import { convert, parseInput } from "../src/formats.ts";
import { INSTRUCTIONS, question, renderRun } from "../src/investigate.ts";
import { paced } from "../src/pace.ts";
import { loadRuns } from "../src/runs.ts";
import { lit, TrajectDb } from "../src/trajectdb.ts";
import { parseProposal, verifyProposal } from "../src/verify.ts";

interface LabelRun {
  scenario: string;
  failed: boolean;
  fault: string | null;
  visibleIn: "structure" | "content" | null;
  rich: { runId: string; firstWrongStep: number | null };
}

const flag = (name: string, fallback: string): string => {
  const at = process.argv.indexOf(name);
  return at !== -1 && process.argv[at + 1] !== undefined ? process.argv[at + 1]! : fallback;
};

const pack = flag("--pack", "refund");
const model = flag("--model", "google:gemini-3.1-flash-lite");
const limit = Number(flag("--limit", "0"));
// Kept beside the result of an earlier run, so a change to the investigator can be compared with what came before it.
const tag = flag("--tag", "");
const db = new TrajectDb(process.env["TRAJECTDB_URL"] ?? "http://127.0.0.1:4318");
if (!(await db.healthy())) throw new Error(`No TrajectDB at ${db.baseUrl}.`);

const converted = convert(parseInput(await readFile(`samples/${pack}-rich.json`, "utf8")));
await db.ingest(converted.spans);
const runs = new Map((await loadRuns(db, converted.runIds)).map((run) => [run.id, run]));
let labels = (JSON.parse(await readFile(`bench/seeded/${pack}-labels.json`, "utf8")) as { runs: LabelRun[] }).runs.filter((label) => runs.has(label.rich.runId));
if (limit > 0) labels = labels.slice(0, limit);

const provider = paced(createProviderFromModel(model), Number(process.env["FIRSTFAULT_RPM"] ?? "12"));
const app = createOmega({
  providers: [provider],
  agents: [agent({ name: "FirstfaultInvestigator", instructions: INSTRUCTIONS, model: provider.id })]
});

const cases = labels.map((label) => {
  const run = runs.get(label.rich.runId)!;
  const input = question(run, { knownFailed: false, mustLocate: false, signals: [], split: null }, renderRun(run, 200_000));
  const judges = label.failed
    ? [
        { id: "says-failed", kind: "output.regex", params: { pattern: '"failed"\\s*:\\s*"yes"' } },
        ...(label.rich.firstWrongStep === null
          ? []
          : [{ id: "right-step", kind: "output.regex", params: { pattern: `"first_wrong_step"\\s*:\\s*"?${label.rich.firstWrongStep}"?\\s*[,}]` } }])
      ]
    : [{ id: "no-false-alarm", kind: "output.regex", params: { pattern: '"failed"\\s*:\\s*"(no|unsure)"' } }];
  return { id: label.scenario, input, judges };
});

const result = await app.evaluate({
  id: `firstfault-investigator-${pack}`,
  name: `Firstfault investigator on the ${pack} desk`,
  description: "Does the investigator call each seeded run the right way and name the seeded step?",
  judges: [{ id: "no-failed-turn", kind: "trace.excludes", params: { kinds: ["run.failed"] } }],
  cases
});
await flushDefaultTrajectDbEgress(true);

// A case the model never answered (quota, outage) is not a wrong answer. Score nothing then.
const unasked = result.caseResults.filter((item) => typeof item.error === "string" && /Model provider .* failed/.test(item.error));
if (unasked.length > 0) {
  console.log(`The model could not be asked for ${unasked.length} of ${result.caseResults.length} cases (quota or outage). Nothing was scored; run this again later.`);
  console.log(`  ${String(unasked[0]!.error).replace(/\s+/g, " ").slice(0, 200)}`);
  process.exit(4);
}

// Score, per case, with Omega's judges and with our own quote check; store both in TrajectDB.
const scores: Record<string, unknown>[] = [];
const lines: Record<string, unknown>[] = [];
let quoted = 0;
let claimed = 0;
let repaired = 0;
for (const item of result.caseResults) {
  const label = labels.find((candidate) => candidate.scenario === item.id)!;
  const run = runs.get(label.rich.runId)!;
  const text = typeof item.output.content === "string" ? item.output.content : JSON.stringify(item.output.content);
  const proposal = parseProposal(text);
  let quoteOk: boolean | null = null;
  if (proposal?.repaired) repaired++;
  if (proposal && proposal.failed === "yes") {
    claimed++;
    quoteOk = verifyProposal(run, proposal).ok;
    if (quoteOk) quoted++;
  }
  // Omega's TrajectDB sink records the investigator's run under its run id.
  const traced = await db.query(`SELECT trace_id FROM spans WHERE session_id = ${lit(item.runId)} LIMIT 1`).catch(() => ({ rows: [] as Record<string, unknown>[] }));
  const traceId = traced.rows[0] ? String(traced.rows[0]["trace_id"]) : null;
  const failedJudges = item.judgeResults.filter((judge) => !judge.passed).map((judge) => judge.id);
  console.log(`${item.passed ? "PASS" : "FAIL"}  ${item.id.padEnd(36)} score ${item.score.toFixed(2)}${failedJudges.length > 0 ? `  failed: ${failedJudges.join(", ")}` : ""}${quoteOk === false ? "  quote not in the record" : ""}`);
  lines.push({ case: item.id, seeded: label.fault, seededStep: label.rich.firstWrongStep, passed: item.passed, score: item.score, failedJudges, quoteOk, answered: proposal ? { failed: proposal.failed, step: proposal.firstWrongStep } : null, repaired: proposal?.repaired === true, investigatorTrace: traceId, error: item.error ?? null });
  if (traceId === null) continue;
  for (const judge of item.judgeResults) {
    scores.push({
      idempotency_key: `firstfault-eval:${result.id}:${item.id}:${judge.id}:${item.runId}`,
      trace_id: traceId,
      name: `firstfault.eval.${judge.id}`,
      value_num: judge.score,
      value_bool: judge.passed,
      source: "PROGRAMMATIC",
      evaluator_version: `omega-eval:${result.id}`,
      rationale: `${item.id}: ${judge.reason}`.slice(0, 500)
    });
  }
  if (quoteOk !== null) {
    scores.push({
      idempotency_key: `firstfault-eval:${result.id}:${item.id}:quote-in-record:${item.runId}`,
      trace_id: traceId,
      name: "firstfault.eval.quote-in-record",
      value_num: quoteOk ? 1 : 0,
      value_bool: quoteOk,
      source: "PROGRAMMATIC",
      evaluator_version: `omega-eval:${result.id}`,
      rationale: `${item.id}: ${quoteOk ? "every quote was found in the step it names" : "a quote was not found in the step it names"}`
    });
  }
}
if (scores.length > 0) await db.putScores(scores);

console.log(`\n${result.id}: ${result.passedCases} of ${result.caseResults.length} cases passed, score ${result.score.toFixed(2)}`);
console.log(`Quotes found in the record: ${quoted} of ${claimed} answers that claimed a failure.`);
if (repaired > 0) console.log(`Replies that were not valid JSON and were read all the same: ${repaired}.`);
console.log(`${scores.length} scores stored in TrajectDB on the investigator's own traces. The cases it got wrong:`);
console.log(`  SELECT trace_id, name, rationale FROM scores WHERE evaluator_version = ${lit(`omega-eval:${result.id}`)} AND value_bool = false`);

await mkdir("evals/results", { recursive: true });
const out = `evals/results/${result.id}-${model.replace(/[^A-Za-z0-9.-]+/g, "_")}${tag !== "" ? `-${tag}` : ""}.json`;
await writeFile(out, `${JSON.stringify({ suite: result.id, model, ranAt: new Date().toISOString(), passed: result.passedCases, cases: result.caseResults.length, score: result.score, quotesFound: quoted, claims: claimed, repaired, lines }, null, 2)}\n`);
console.log(`Written to ${out}`);
process.exit(0);
