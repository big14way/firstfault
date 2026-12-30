// Seeded runs: a small agent built on Omega is run for real, many times, and each run is
// recorded twice by Omega itself, into the same TrajectDB:
//   thin  Omega's TrajectDB sink: tool names, order and status only
//   rich  Omega's OpenTelemetry export with message content: arguments, results, model text
// Some runs get a fault put in on purpose (see packs.ts). The spans Omega wrote are then
// exported to samples/<pack>-thin.json and samples/<pack>-rich.json, and what was seeded
// goes to bench/seeded/<pack>-labels.json.
//
// These runs are ours and the faults are ours. They are not a claim about anyone else's runs.
//
//   set -a; . ./.env; set +a
//   node bench/seeded/generate.ts --pack refund|trip [--model google:gemini-3.1-flash-lite] [--resume] [--pause 2]
//
// --resume keeps the runs already in the pack's files and records only the scenarios that are missing.
// --pause is an extra wait in seconds between runs. Model calls are already paced (FIRSTFAULT_RPM, default 12 a minute).
import { readFile, writeFile } from "node:fs/promises";
import { paced } from "../../src/pace.ts";
import { loadRuns } from "../../src/runs.ts";
import { lit, TrajectDb } from "../../src/trajectdb.ts";
import type { Run } from "../../src/types.ts";
import { PACKS, type Scenario } from "./packs.ts";

const flag = (name: string, fallback: string): string => {
  const at = process.argv.indexOf(name);
  return at !== -1 && process.argv[at + 1] !== undefined ? process.argv[at + 1]! : fallback;
};

const packName = flag("--pack", "refund");
const pack = PACKS[packName];
if (!pack) throw new Error(`Unknown pack ${packName}. Known: ${Object.keys(PACKS).join(", ")}.`);
const model = flag("--model", "google:gemini-3.1-flash-lite");
const url = process.env["TRAJECTDB_URL"] ?? "http://127.0.0.1:4318";

// Both of Omega's recorders point at the same TrajectDB. Set before Omega is loaded.
process.env["OMEGA_TRAJECTDB_URL"] = url;
process.env["OTEL_EXPORTER_OTLP_ENDPOINT"] = url;
process.env["OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT"] = "true";
process.env["OTEL_SERVICE_NAME"] = `firstfault-seeded-${packName}`;
const { closeDefaultTraceEgress, createProviderFromModel, deriveTrajectTraceId, flushDefaultTrajectDbEgress, runAgent } = await import("@future-agi/omega-core");
// One paced provider for the whole recording, so a free model's requests-per-minute limit is not hit mid-run.
const provider = paced(createProviderFromModel(model), Number(process.env["FIRSTFAULT_RPM"] ?? "12"));

const db = new TrajectDb(url);
if (!(await db.healthy())) throw new Error(`No TrajectDB at ${url}.`);

const SPAN_FIELDS =
  "trace_id, span_id, parent_span_id, agent_name, session_id, name, kind, tool_name, model, start_ns, end_ns, status, status_message, " +
  "tool_args, tool_result, input_text, output_text, attributes";

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const sequence = (run: Run): string[] => run.steps.filter((step) => step.kind === "TOOL").map((step) => `${step.name}${step.status === "ERROR" ? "!" : ""}`);

/** Where the seeded fault sits in one recording of the run: the position of the n-th call of the faulty tool. */
const place = (run: Run, scenario: Scenario<never>): number | null => {
  if (!scenario.fault || scenario.fault.tool === null) return null;
  const calls = run.steps.filter((step) => step.kind === "TOOL" && step.name === scenario.fault!.tool);
  return calls[scenario.fault.call - 1]?.position ?? null;
};

let labels: Record<string, unknown>[] = [];
let thinSpans: Record<string, unknown>[] = [];
let richSpans: Record<string, unknown>[] = [];
const pause = Number(flag("--pause", "2")) * 1000;
if (process.argv.includes("--resume")) {
  try {
    labels = (JSON.parse(await readFile(`bench/seeded/${packName}-labels.json`, "utf8")) as { runs: Record<string, unknown>[] }).runs;
    thinSpans = (JSON.parse(await readFile(`samples/${packName}-thin.json`, "utf8")) as { spans: Record<string, unknown>[] }).spans;
    richSpans = (JSON.parse(await readFile(`samples/${packName}-rich.json`, "utf8")) as { spans: Record<string, unknown>[] }).spans;
    console.log(`Resuming: ${labels.length} runs already recorded.`);
  } catch {
    console.log("Nothing to resume from; recording every scenario.");
  }
}
const recorded = new Set(labels.map((label) => String(label["scenario"])));
const alreadyRecorded = labels.length;
/** The model that answered in a run, read from the run's own recorded spans. */
const modelOf = (richId: string): string => {
  const span = richSpans.find((row) => row["trace_id"] === richId && typeof row["model"] === "string" && row["model"] !== "");
  return span ? String(span["model"]) : "";
};
const save = async (): Promise<void> => {
  // Scenario order, whatever order the runs were recorded in.
  const order = new Map(pack.scenarios.map((scenario, index) => [scenario.name, index]));
  labels.sort((a, b) => (order.get(String(a["scenario"])) ?? 0) - (order.get(String(b["scenario"])) ?? 0));
  // A pack can be recorded over several sittings with different models, so each run says which one it was.
  for (const label of labels) label["model"] = modelOf(String((label["rich"] as { runId: string }).runId));
  const models = [...new Set(labels.map((label) => String(label["model"])).filter((name) => name !== ""))];
  await writeFile(`samples/${packName}-thin.json`, `${JSON.stringify({ spans: thinSpans }, null, 1)}\n`);
  await writeFile(`samples/${packName}-rich.json`, `${JSON.stringify({ spans: richSpans }, null, 1)}\n`);
  await writeFile(`bench/seeded/${packName}-labels.json`, `${JSON.stringify({ pack: packName, agent: pack.agentName, models, generatedAt: new Date().toISOString(), runs: labels }, null, 2)}\n`);
};
const cleaned = (row: Record<string, unknown>): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) if (value !== null && value !== "") out[key] = value;
  return out;
};

for (const scenario of pack.scenarios) {
  if (recorded.has(scenario.name)) continue;
  await sleep(pause);
  let output: { id: string; traceId?: string } | null = null;
  for (let attempt = 0; attempt < 7 && output === null; attempt++) {
    try {
      output = await runAgent(
        { name: pack.agentName, instructions: scenario.instructions, model, tools: pack.toolsFor(scenario.world) },
        scenario.message,
        { run: { maxToolCalls: 12, signal: AbortSignal.timeout(300_000) }, providerFromModel: () => provider }
      );
    } catch (error) {
      const message = String(error instanceof Error ? error.message : error);
      if (/PerDay/i.test(message)) {
        await save();
        console.log(`Stopping at ${scenario.name}: the model's quota for the day is used up. ${labels.length} runs are saved; run again with --resume to record the rest.`);
        process.exit(0);
      }
      console.log(`  ${scenario.name}: ${message.replace(/\s+/g, " ").slice(0, 140)}; trying again`);
      await sleep(Math.min(60_000, 20_000 * (attempt + 1)));
    }
  }
  if (output === null) {
    console.log(`SKIPPED ${scenario.name}: the model did not answer`);
    continue;
  }
  await flushDefaultTrajectDbEgress(true);
  await closeDefaultTraceEgress();
  await sleep(600);

  const thinRows = (await db.query(`SELECT ${SPAN_FIELDS} FROM spans WHERE session_id = ${lit(output.id)} ORDER BY start_ns`)).rows;
  const richId = deriveTrajectTraceId(String(output.traceId));
  const richRows = (await db.query(`SELECT ${SPAN_FIELDS} FROM spans WHERE trace_id = ${lit(richId)} ORDER BY start_ns`)).rows;
  if (thinRows.length === 0 || richRows.length === 0) {
    console.log(`SKIPPED ${scenario.name}: recorded ${thinRows.length} thin and ${richRows.length} rich spans`);
    continue;
  }
  const thinId = String(thinRows[0]!["trace_id"]);
  const [thin, rich] = await loadRuns(db, [thinId, richId]).then((runs) => [runs.find((run) => run.id === thinId), runs.find((run) => run.id === richId)]);
  if (!thin || !rich) {
    console.log(`SKIPPED ${scenario.name}: could not read the run back`);
    continue;
  }

  // Did the run turn out the way the scenario meant it to?
  const steps = sequence(rich);
  let asMeant: boolean;
  if (scenario.fault === null) asMeant = pack.clean(steps, scenario);
  else {
    asMeant = scenario.fault.tool === null || place(rich, scenario) !== null;
    if (asMeant && scenario.fault.happened) asMeant = scenario.fault.happened(steps);
    if (asMeant && scenario.fault.args) {
      const at = place(rich, scenario);
      const args = rich.steps.find((step) => step.position === at)?.args ?? "";
      if (scenario.fault.args.include !== undefined && !args.includes(scenario.fault.args.include)) asMeant = false;
      if (scenario.fault.args.exclude !== undefined && args.includes(scenario.fault.args.exclude)) asMeant = false;
    }
  }
  console.log(`${asMeant ? "ok     " : "DROPPED"} ${scenario.name.padEnd(40)} ${steps.join(" > ")}`);
  if (!asMeant) continue;

  for (const row of thinRows) thinSpans.push(cleaned(row));
  for (const row of richRows) richSpans.push(cleaned(row));
  labels.push({
    scenario: scenario.name,
    failed: scenario.fault !== null,
    fault: scenario.fault?.kind ?? null,
    visibleIn: scenario.fault?.visibleIn ?? null,
    thin: { runId: thinId, firstWrongStep: place(thin, scenario), steps: sequence(thin) },
    rich: { runId: richId, firstWrongStep: place(rich, scenario), steps: rich.steps.length }
  });
  await save();
}

// A sitting that recorded nothing new leaves the saved files as they are.
if (labels.length !== alreadyRecorded || alreadyRecorded === 0) await save();
console.log(`\n${labels.length} of ${pack.scenarios.length} runs kept: samples/${packName}-thin.json (${thinSpans.length} spans), samples/${packName}-rich.json (${richSpans.length} spans), bench/seeded/${packName}-labels.json`);
process.exit(0);
