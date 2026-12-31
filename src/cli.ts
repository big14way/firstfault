import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { checkRuns } from "./check.ts";
import { readRuns, runFiles } from "./files.ts";
import { convert, parseLines } from "./formats.ts";
import { errorClusters, groupFindings, groupLines } from "./groups.ts";
import { reportPage } from "./html.ts";
import { pageData } from "./page.ts";
import { applyPromotion, askYes, describePlan, planPromotion, SCORE_NAME } from "./promote.ts";
import { jsonReport, modelUseLine, table, terminalReport } from "./report.ts";
import { listRunIds } from "./runs.ts";
import { store } from "./store.ts";
import { isReadOnly, lit, TrajectDb } from "./trajectdb.ts";
import type { Finding } from "./types.ts";

const USAGE = `Firstfault: find the first step where a recorded agent run went wrong.

  node src/cli.ts check <runs file>         load the runs into TrajectDB and check them
  node src/cli.ts check <folder>            the same, for every runs file in the folder
  node src/cli.ts check --project <name>    check runs TrajectDB already holds for a project
  node src/cli.ts check --run <id>          check one run TrajectDB already holds
  node src/cli.ts check --all               check every run TrajectDB holds
  node src/cli.ts promote <findings.json>   save confirmed findings as regression cases
                                            (asks first; nothing is written without a yes)
  node src/cli.ts query "<statement>"       run one of the statements a finding prints, read-only

Options
  --db <url>           TrajectDB address (default: $TRAJECTDB_URL or http://127.0.0.1:4318)
  --json <file>        also write the findings as JSON
  --html <file>        also write the report as one HTML page to open in a browser
  --show-uncertain     list runs Firstfault is unsure about, not only the failed ones
  --with-stored        also compare with good runs of the same agent stored earlier (by default
                       only when the batch has fewer than 5 good runs of that agent to compare)
  --no-stored          never compare with stored runs
  --no-memory          ignore the faults confirmed earlier with promote
  --model <name>       also read step content with this model, e.g. google:gemini-3.5-flash
                       (default: $FIRSTFAULT_MODEL; without one, only the rules run)
  --all-failed         every run in the batch is known to have failed; find where
  --run <id>           check: the run to check; promote: only this run of the file
  --dataset <name>     promote: dataset to add the runs to (default: firstfault_regressions)
  --yes                promote: do not ask, write straight away

Runs file (.json, .jsonl or .ndjson, also packed as .gz): TrajectDB spans ({"spans": [...]} or
one span per line), OpenTelemetry JSON (an export, one export per line, or a list of spans),
or a list of runs, each with its steps under history, messages, traj, trajectory or steps.`;

interface Args {
  command: string;
  file: string | null;
  flags: Map<string, string | true>;
}

const VALUE_FLAGS = new Set(["--db", "--json", "--html", "--project", "--model", "--run", "--dataset"]);
const SWITCHES = new Set(["--help", "--all", "--all-failed", "--with-stored", "--no-stored", "--no-memory", "--show-uncertain", "--yes"]);

const parseArgs = (argv: string[]): Args => {
  const flags = new Map<string, string | true>();
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (!arg.startsWith("--")) {
      rest.push(arg);
      continue;
    }
    const equals = arg.indexOf("=");
    const name = equals === -1 ? arg : arg.slice(0, equals);
    if (VALUE_FLAGS.has(name)) {
      const value = equals === -1 ? argv[++i] : arg.slice(equals + 1);
      if (value === undefined || value === "") throw new Error(`${name} needs a value.`);
      flags.set(name, value);
    } else if (SWITCHES.has(arg)) flags.set(arg, true);
    // A mistyped option must not be dropped quietly: the check would run without it and look fine.
    else throw new Error(`Unknown option ${arg}. Run with --help to see the options.`);
  }
  return { command: rest[0] ?? "", file: rest[1] ?? null, flags };
};

const fail = (message: string): never => {
  console.error(message);
  process.exit(2);
};

const main = async (): Promise<void> => {
  const args = parseArgs(process.argv.slice(2));
  if (!["check", "promote", "query"].includes(args.command) || args.flags.has("--help")) {
    console.log(USAGE);
    process.exit(args.command === "" || args.flags.has("--help") ? 0 : 2);
  }

  const url = (args.flags.get("--db") as string | undefined) ?? process.env["TRAJECTDB_URL"] ?? "http://127.0.0.1:4318";
  const db = new TrajectDb(url, process.env["TRAJECTDB_API_KEY"]);
  if (!(await db.healthy())) {
    fail(`No TrajectDB answering at ${url}. Start one with "npm run db" or pass --db <url>.`);
  }

  if (args.command === "query") {
    // Every finding prints the statement behind it. This runs one, so the finding can be checked by hand.
    const statement = args.file;
    if (statement === null) return fail('Give the statement in quotes, for example: node src/cli.ts query "SELECT trace_id, status FROM traces LIMIT 5"');
    if (!isReadOnly(statement)) fail("query only reads from TrajectDB. This statement would write, so it was not sent.");
    const result = await db.query(statement).catch((error: unknown) => fail(`TrajectDB refused the statement: ${error instanceof Error ? error.message : String(error)}`));
    console.log(table(result.columns, result.rows));
    console.log(`\n${result.rows.length} ${result.rows.length === 1 ? "row" : "rows"} from TrajectDB at ${url}`);
    process.exit(0);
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
    const target = args.file;
    const paths: string[] = await runFiles(target).catch(() => fail(`Cannot read ${target}.`));
    if (paths.length === 0) fail(`No .json, .jsonl or .ndjson file in ${target}.`);
    const files: { path: string; raw: string }[] = [];
    for (const path of paths) files.push({ path, raw: await readRuns(path).catch(() => fail(`Cannot read ${path}.`)) });
    const digest = createHash("sha1");
    for (const file of files) digest.update(file.raw);
    const project = (args.flags.get("--project") as string | undefined) ??
      `ff-${basename(target).replace(/[^A-Za-z0-9]+/g, "-").slice(0, 24)}-${digest.digest("hex").slice(0, 6)}`;
    const found = new Set<string>();
    const formats = new Set<string>();
    const leftOut: string[] = [];
    const notJson: string[] = [];
    const renamed: { from: string; to: string }[] = [];
    let repeated = 0;
    for (const file of files) {
      let converted;
      let parsed;
      try {
        parsed = parseLines(file.raw);
      } catch (error) {
        // In a folder, a file that cannot be read is named and left out; the rest are still checked.
        if (files.length === 1) throw error;
        notJson.push(basename(file.path));
        continue;
      }
      if (parsed.badLines.length > 0) {
        const n = parsed.badLines.length;
        console.error(`${basename(file.path)}: ${n} ${n === 1 ? "line is" : "lines are"} not JSON and ${n === 1 ? "was" : "were"} left out (line ${parsed.badLines.slice(0, 5).join(", ")}${n > 5 ? ", …" : ""}). A run that lost a step this way is checked without it.`);
      }
      try {
        converted = convert(parsed.value, project);
      } catch (error) {
        // In a folder, a file that holds no runs (an answer key, a readme in JSON) is named and left out.
        if (files.length === 1) throw error;
        leftOut.push(basename(file.path));
        continue;
      }
      const stored = await store(db, converted);
      renamed.push(...stored.renamed);
      repeated += stored.repeated + stored.runIds.filter((id) => found.has(id)).length;
      for (const id of stored.runIds) found.add(id);
      formats.add(converted.format);
    }
    if (notJson.length > 0) console.error(`Left out, not valid JSON: ${notJson.join(", ")}`);
    if (leftOut.length > 0) console.error(`Left out, no runs in them: ${leftOut.join(", ")}`);
    if (repeated > 0) console.error(`${repeated} ${repeated === 1 ? "run is" : "runs are"} in the input more than once, with the same id and the same steps, and ${repeated === 1 ? "is" : "are"} checked once.`);
    if (renamed.length > 0) {
      console.error(`${renamed.length} ${renamed.length === 1 ? "run has an id" : "runs have ids"} that TrajectDB already holds for a different run. ` +
        `${renamed.length === 1 ? "It is" : "They are"} checked under a name of ${renamed.length === 1 ? "its" : "their"} own: ` +
        `${renamed.slice(0, 5).map((one) => `${one.from} as ${one.to}`).join(", ")}${renamed.length > 5 ? ", …" : ""}`);
    }
    runIds = [...found];
    const read = files.length - leftOut.length - notJson.length;
    source = files.length === 1 ? `${target} (${[...formats][0]}, ${runIds.length} runs)` : `${target} (${read} files, ${[...formats].join(" + ")}, ${runIds.length} runs)`;
    pageSource = files.length === 1 ? basename(target) : `${basename(target)} (${read} files)`;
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
  if (args.flags.has("--with-stored") && args.flags.has("--no-stored")) fail("Give --with-stored or --no-stored, not both.");
  const storedNotes: string[] = [];
  const findings = await checkRuns(db, runIds, {
    ...(args.flags.has("--with-stored") ? { useStoredRuns: true } : args.flags.has("--no-stored") ? { useStoredRuns: false } : {}),
    onPool: (agent, from) => {
      if (from.stored > 0) storedNotes.push(`${agent}: ${from.batch} good ${from.batch === 1 ? "run" : "runs"} in this batch and ${from.stored} stored earlier`);
    },
    useMemory: !args.flags.has("--no-memory"),
    allFailed: args.flags.has("--all-failed"),
    ...(model !== "" ? { model } : {}),
    onProgress: (note) => console.error(`  ${note}`)
  });
  console.log(`Firstfault · ${source} · TrajectDB at ${url} · ${model !== "" ? `rules + ${model}` : "rules only"}`);
  if (storedNotes.length > 0) console.log(`Compared with ${storedNotes.join("; ")}.`);
  console.log("");
  console.log(terminalReport(findings, args.flags.has("--show-uncertain")));
  const use = modelUseLine(findings);
  if (use !== "") console.log(`\n${use}`);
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
