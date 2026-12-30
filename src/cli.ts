import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { checkRuns } from "./check.ts";
import { convert, parseInput } from "./formats.ts";
import { errorClusters, groupFindings, groupLines } from "./groups.ts";
import { reportPage } from "./html.ts";
import { pageData } from "./page.ts";
import { applyPromotion, askYes, describePlan, planPromotion, SCORE_NAME } from "./promote.ts";
import { jsonReport, terminalReport } from "./report.ts";
import { listRunIds } from "./runs.ts";
import { lit, TrajectDb } from "./trajectdb.ts";
import type { Finding } from "./types.ts";

const USAGE = `Firstfault: find the first step where a recorded agent run went wrong.

  node src/cli.ts check <runs file>         load the runs into TrajectDB and check them
  node src/cli.ts check --project <name>    check runs TrajectDB already holds for a project
  node src/cli.ts check --run <id>          check one run TrajectDB already holds
  node src/cli.ts check --all               check every run TrajectDB holds
  node src/cli.ts promote <findings.json>   save confirmed findings as regression cases
                                            (asks first; nothing is written without a yes)

Options
  --db <url>           TrajectDB address (default: $TRAJECTDB_URL or http://127.0.0.1:4318)
  --json <file>        also write the findings as JSON
  --html <file>        also write the report as one HTML page to open in a browser
  --show-uncertain     list runs Firstfault is unsure about, not only the failed ones
  --no-stored          compare only with good runs from this batch, not ones already stored
  --no-memory          ignore the faults confirmed earlier with promote
  --model <name>       also read step content with this model, e.g. google:gemini-3.5-flash
                       (default: $FIRSTFAULT_MODEL; without one, only the rules run)
  --all-failed         every run in the batch is known to have failed; find where
  --run <id>           check: the run to check; promote: only this run of the file
  --dataset <name>     promote: dataset to add the runs to (default: firstfault_regressions)
  --yes                promote: do not ask, write straight away

Runs file: TrajectDB spans ({"spans": [...]} or one span per line), OpenTelemetry JSON,
or a list of runs, each with its steps under history, messages, traj, trajectory or steps.`;

interface Args {
  command: string;
  file: string | null;
  flags: Map<string, string | true>;
}

const VALUE_FLAGS = new Set(["--db", "--json", "--html", "--project", "--model", "--run", "--dataset"]);

const parseArgs = (argv: string[]): Args => {
  const flags = new Map<string, string | true>();
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (!arg.startsWith("--")) {
      rest.push(arg);
      continue;
    }
    if (VALUE_FLAGS.has(arg)) {
      const value = argv[++i];
      if (value === undefined) throw new Error(`${arg} needs a value.`);
      flags.set(arg, value);
    } else flags.set(arg, true);
  }
  return { command: rest[0] ?? "", file: rest[1] ?? null, flags };
};

const fail = (message: string): never => {
  console.error(message);
  process.exit(2);
};

const main = async (): Promise<void> => {
  const args = parseArgs(process.argv.slice(2));
  if ((args.command !== "check" && args.command !== "promote") || args.flags.has("--help")) {
    console.log(USAGE);
    process.exit(args.command === "" || args.flags.has("--help") ? 0 : 2);
  }

  const url = (args.flags.get("--db") as string | undefined) ?? process.env["TRAJECTDB_URL"] ?? "http://127.0.0.1:4318";
  const db = new TrajectDb(url, process.env["TRAJECTDB_API_KEY"]);
  if (!(await db.healthy())) {
    fail(`No TrajectDB answering at ${url}. Start one with "npm run db" or pass --db <url>.`);
  }

  if (args.command === "promote") {
    if (args.file === null) return fail(USAGE);
    const raw = await readFile(args.file, "utf8").catch(() => fail(`Cannot read ${args.file}.`));
    let findings = (JSON.parse(raw as string) as { runs?: Finding[] }).runs ?? [];
    const only = args.flags.get("--run");
    if (typeof only === "string") findings = findings.filter((finding) => finding.runId === only);
    const dataset = (args.flags.get("--dataset") as string | undefined) ?? "firstfault_regressions";
    const plan = planPromotion(findings, dataset);
    if (plan.runIds.length === 0) fail("No FAILED finding with a located step to promote.");
    console.log(describePlan(plan, findings, url));
    const agreed = args.flags.has("--yes") || (await askYes("\nWrite this?"));
    if (!agreed) {
      console.log("\nNothing was written.");
      process.exit(0);
    }
    const written = await applyPromotion(db, plan);
    console.log(`\nWritten: ${plan.scores.length} scores, dataset ${dataset}${written.version === null ? "" : ` version ${String(written.version)}`}.`);
    console.log(`Read them back:\n  SELECT trace_id, span_id, value_num, value_cat, rationale FROM scores WHERE name = ${lit(SCORE_NAME)}\n  SELECT item_id, source_trace_id FROM dataset(${lit(dataset)})`);
    process.exit(0);
  }

  let runIds: string[];
  let source: string;
  let pageSource: string; // the same, in the words the report page shows
  if (args.file !== null) {
    const raw = await readFile(args.file, "utf8").catch(() => fail(`Cannot read ${args.file}.`));
    const project = (args.flags.get("--project") as string | undefined) ??
      `ff-${basename(args.file).replace(/[^A-Za-z0-9]+/g, "-").slice(0, 24)}-${createHash("sha1").update(raw as string).digest("hex").slice(0, 6)}`;
    const converted = convert(parseInput(raw as string), project);
    if (converted.spans.length > 0) await db.ingest(converted.spans);
    for (const body of converted.otlp) await db.ingestOtlp(body);
    runIds = converted.runIds;
    source = `${args.file} (${converted.format}, ${runIds.length} runs)`;
    pageSource = basename(args.file);
  } else if (typeof args.flags.get("--run") === "string") {
    runIds = [args.flags.get("--run") as string];
    source = `run ${runIds[0]!}`;
    pageSource = source;
  } else if (typeof args.flags.get("--project") === "string") {
    runIds = await listRunIds(db, args.flags.get("--project") as string);
    source = `project ${args.flags.get("--project") as string}`;
    pageSource = source;
  } else if (args.flags.has("--all")) {
    runIds = await listRunIds(db);
    source = "every run stored";
    pageSource = "every run in the database";
  } else {
    return fail(USAGE);
  }
  if (runIds.length === 0) fail(`No runs found in ${source}.`);

  const model = (args.flags.get("--model") as string | undefined) ?? process.env["FIRSTFAULT_MODEL"] ?? "";
  const findings = await checkRuns(db, runIds, {
    useStoredRuns: !args.flags.has("--no-stored"),
    useMemory: !args.flags.has("--no-memory"),
    allFailed: args.flags.has("--all-failed"),
    ...(model !== "" ? { model } : {}),
    onProgress: (note) => console.error(`  ${note}`)
  });
  console.log(`Firstfault · ${source} · TrajectDB at ${url} · ${model !== "" ? `rules + ${model}` : "rules only"}\n`);
  console.log(terminalReport(findings, args.flags.has("--show-uncertain")));
  const groups = groupFindings(findings);
  if (groups.length > 0) console.log(`\n${groupLines(groups, await errorClusters(db, findings)).join("\n")}`);

  const jsonPath = args.flags.get("--json");
  if (typeof jsonPath === "string") {
    await writeFile(jsonPath, jsonReport(findings, { source, trajectdb: url, checkedAt: new Date().toISOString() }));
    console.log(`\nFindings written to ${jsonPath}`);
  }
  const htmlPath = args.flags.get("--html");
  if (typeof htmlPath === "string") {
    const data = await pageData(db, findings, { source: pageSource, trajectdb: url, readBy: model !== "" ? `rules and ${model}` : "rules alone, with no model" });
    await writeFile(htmlPath, reportPage(data));
    console.log(`\nReport page written to ${htmlPath}`);
  }
  process.exit(findings.some((finding) => finding.verdict === "FAILED") ? 1 : 0);
};

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(2);
});
