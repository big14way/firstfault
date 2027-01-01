import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { checkRuns } from "./check.ts";
import { readRuns, runFiles } from "./files.ts";
import { convert, parseLines, safeId, underProject } from "./formats.ts";
import { errorClusters, groupFindings, groupLines } from "./groups.ts";
import { reportPage } from "./html.ts";
import { pageData } from "./page.ts";
import { applyPromotion, askYes, describePlan, planPromotion, SCORE_NAME } from "./promote.ts";
import { jsonReport, modelUseLine, table, terminalReport } from "./report.ts";
import { listRunIds } from "./runs.ts";
import { MIN_POOL_SOFT, readAs } from "./signals.ts";
import { store } from "./store.ts";
import { isReadOnly, lit, TrajectDb } from "./trajectdb.ts";
import type { Finding } from "./types.ts";

const USAGE = `Firstfault: find the first step where a recorded agent run went wrong.

  node src/cli.ts check <runs file>         load the runs into TrajectDB and check them
  node src/cli.ts check <folder>            the same, for every runs file in the folder
  node src/cli.ts check --project <name>    check runs TrajectDB already holds for a project
                                            (a file's runs are stored as project ff-<file name>-<6 characters>,
                                            or under <name> when --project is given with the file; spans that
                                            already name a project keep it unless --project is given)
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
  --lookups <names>    steps that only look something up, whatever their names suggest (a,b,c)
  --changes <names>    steps that change something, whatever their names suggest (a,b,c)
  --run <id>           check: the run to check; promote: only this run of the file
  --dataset <name>     promote: dataset to add the runs to (default: firstfault_regressions)
  --yes                promote: do not ask, write straight away

Runs file (.json, .jsonl or .ndjson, also packed as .gz): TrajectDB spans ({"spans": [...]} or
one span per line), OpenTelemetry JSON (an export, one export per line, or a list of spans),
or a list of runs, each with its steps under history, messages, traj, trajectory or steps.`;

interface Args {
  command: string;
  file: string | null;
  /** Anything given after the file. No command takes a second one, and it must not be dropped quietly. */
  more: string[];
  flags: Map<string, string | true>;
}

const VALUE_FLAGS = new Set(["--db", "--json", "--html", "--project", "--model", "--run", "--dataset", "--lookups", "--changes"]);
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
  return { command: rest[0] ?? "", file: rest[1] ?? null, more: rest.slice(2), flags };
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

  // Said before anything is loaded: whether a reply reads as a failure depends on what its step does.
  const named = (flag: string): string[] => ((args.flags.get(flag) as string | undefined) ?? "").split(",").map((name) => name.trim()).filter((name) => name !== "");
  const both = named("--lookups").filter((name) => named("--changes").includes(name));
  if (both.length > 0) fail(`${both.join(", ")} cannot be both a lookup and a change. Name it under --lookups or under --changes.`);
  readAs({ lookups: named("--lookups"), changes: named("--changes") });

  // One file or one folder. A second file would be left unread, and a check of half the runs looks like a check of all of them.
  if (args.command === "check" && args.file !== null && args.more.length > 0) {
    fail(`check takes one file or one folder, and ${args.more.length + 1} were given: ${[args.file, ...args.more].join(", ")}. Put the files in one folder and check the folder, or check them one at a time.`);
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
    // Without a terminal there is nobody to ask, and typed input that is piped in is not an answer.
    if (!args.flags.has("--yes") && !process.stdin.isTTY) {
      console.log("\nNothing was written: this was not run in a terminal, so the question could not be asked. Run it in a terminal, or pass --yes to write without asking.");
      process.exit(0);
    }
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
  /** Stored run id to the id the input file gave the run, where the two differ. */
  const given = new Map<string, string>();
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
    const asked = args.flags.get("--project") as string | undefined;
    const project = asked ?? `ff-${basename(target).replace(/[^A-Za-z0-9]+/g, "-").slice(0, 24)}-${digest.digest("hex").slice(0, 6)}`;
    const found = new Set<string>();
    const formats = new Set<string>();
    const leftOut: string[] = [];
    const notJson: string[] = [];
    const renamed: { from: string; to: string }[] = [];
    let repeated = 0;
    let inParts = 0;
    let notRuns = 0;
    let outOfOrder = 0;
    let heldAlready = 0;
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
        converted = underProject(convert(parsed.value, project), project, asked !== undefined);
      } catch (error) {
        // In a folder, a file that holds no runs (an answer key, a readme in JSON) is named and left out.
        if (files.length === 1) throw error;
        leftOut.push(basename(file.path));
        continue;
      }
      const stored = await store(db, converted);
      renamed.push(...stored.renamed);
      // A list names a run again only when it is the same run. Spans with a trace id seen in an
      // earlier file are more steps of that trace, whatever they hold: a trace can be recorded in parts.
      const again = stored.runIds.filter((id) => found.has(id)).length;
      repeated += stored.repeated + (converted.format === "run-list" ? again : 0);
      // A run whose steps TrajectDB already held is that run again, not a second part of it.
      inParts += converted.format === "run-list" ? 0 : Math.max(0, again - stored.heldAlready);
      notRuns += converted.skipped;
      outOfOrder += converted.outOfOrder ?? 0;
      heldAlready += stored.heldAlready;
      for (const [id, was] of stored.given) given.set(id, was);
      for (const id of stored.runIds) found.add(id);
      formats.add(converted.format);
    }
    if (notJson.length > 0) console.error(`Left out, not valid JSON: ${notJson.join(", ")}`);
    if (leftOut.length > 0) console.error(`Left out, no runs in them: ${leftOut.join(", ")}`);
    if (notRuns > 0) console.error(`${notRuns} ${notRuns === 1 ? "item in the input is" : "items in the input are"} not a run Firstfault can read (no list of steps under a name it knows) and ${notRuns === 1 ? "was" : "were"} left out.`);
    if (outOfOrder > 0) console.error(`${outOfOrder} ${outOfOrder === 1 ? "run has" : "runs have"} a tool's reply listed before the call that asked for it, so ${outOfOrder === 1 ? "its" : "their"} steps are not in the order they happened. A list has no order but its own: what is found in ${outOfOrder === 1 ? "that run" : "those runs"} rests on the order given and is not to be relied on.`);
    if (repeated > 0) console.error(`${repeated} ${repeated === 1 ? "run is" : "runs are"} in the input more than once, with the same id and the same steps, and ${repeated === 1 ? "is" : "are"} checked once.`);
    if (heldAlready > 0) console.error(`${heldAlready} ${heldAlready === 1 ? "run is" : "runs are"} already in TrajectDB under the same trace and span ids. ${heldAlready === 1 ? "Its" : "Their"} steps were not written a second time, and the check reads the copy TrajectDB holds. If this input records ${heldAlready === 1 ? "it" : "them"} with more or less detail than that copy, check it against an empty database to read it as it is: npm run demo -- <file> does.`);
    if (inParts > 0) console.error(`${inParts} ${inParts === 1 ? "run has" : "runs have"} steps in more than one file under the same trace id. Each is read as one run with all of those steps: a trace can be recorded in parts. If they are different runs that share an id, check the files one at a time.`);
    const other = [...given].filter(([id, was]) => !renamed.some((one) => one.to === id) && id !== was);
    // Stored in another spelling because of its characters, as opposed to stored under another name because the id was taken.
    const respelled = other.filter(([id, was]) => safeId(was) === id);
    const taken = other.filter(([id, was]) => safeId(was) !== id);
    if (respelled.length > 0) {
      console.error(`${respelled.length} run ${respelled.length === 1 ? "id holds" : "ids hold"} characters a TrajectDB id cannot, and ${respelled.length === 1 ? "is" : "are"} stored in another spelling: ` +
        `${respelled.slice(0, 5).map(([id, was]) => `${was} as ${id}`).join(", ")}${respelled.length > 5 ? ", …" : ""}. The findings carry both ids.`);
    }
    if (taken.length > 0) {
      console.error(`${taken.length} ${taken.length === 1 ? "run has an id" : "runs have ids"} already used by another run, in this input or in TrajectDB, and ${taken.length === 1 ? "is" : "are"} stored under another name: ` +
        `${taken.slice(0, 5).map(([id, was]) => `${was} as ${id}`).join(", ")}${taken.length > 5 ? ", …" : ""}. The findings carry both ids.`);
    }
    if (renamed.length > 0) {
      console.error(`${renamed.length} ${renamed.length === 1 ? "run has an id" : "runs have ids"} that TrajectDB already holds with other content: another run, or the same run in another shape, loaded earlier or from another file of this check. ` +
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
    // A run id TrajectDB does not hold is a mistake to report, not a run with nothing wrong.
    const held = await db.query(`SELECT trace_id FROM spans WHERE trace_id = ${lit(runIds[0]!)} LIMIT 1`);
    if (held.rows.length === 0) fail(`No run with the id ${runIds[0]!} in TrajectDB at ${url}. A run loaded from a file keeps the id its file gave it unless the check said it was stored under another.`);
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
  if (runIds.length === 0) {
    // A file's runs are stored under a project named after the file, so the name to ask for is not obvious.
    const held = typeof args.flags.get("--project") === "string" && args.file === null
      ? (await db.query("SELECT DISTINCT project_id FROM spans")).rows.map((row) => String(row["project_id"] ?? "")).filter((name) => name !== "").sort()
      : [];
    fail(`No runs found in ${source}.` + (held.length > 0 ? ` TrajectDB at ${url} holds these projects: ${held.slice(0, 20).join(", ")}${held.length > 20 ? ", …" : ""}. Runs loaded from a file are stored as ff-<file name>-<6 characters> unless --project is given with the file.` : ""));
  }

  const model = (args.flags.get("--model") as string | undefined) ?? process.env["FIRSTFAULT_MODEL"] ?? "";
  if (args.flags.has("--with-stored") && args.flags.has("--no-stored")) fail("Give --with-stored or --no-stored, not both.");
  const storedNotes: string[] = [];
  const aloneNotes: string[] = [];
  const fewNotes: string[] = [];
  const changeNotes: string[] = [];
  let shownLookups: string[] = [];
  let saidOtherwise: { lookups: string[]; changes: string[] } = { lookups: [], changes: [] };
  const noCallNotes: string[] = [];
  let copies = 0;
  const findings = await checkRuns(db, runIds, {
    ...(args.flags.has("--with-stored") ? { useStoredRuns: true } : args.flags.has("--no-stored") ? { useStoredRuns: false } : {}),
    onPool: (agent, from) => {
      if (from.stored > 0) storedNotes.push(`${agent}: ${from.batch} good ${from.batch === 1 ? "run" : "runs"} in this batch and ${from.stored} stored earlier`);
      // Each run is compared with the good runs other than itself.
      if (from.batch + from.stored < MIN_POOL_SOFT) aloneNotes.push(`${agent}: ${from.batch + from.stored} ${from.batch + from.stored === 1 ? "run" : "runs"} with no failed step`);
      else if (from.batch + from.stored === MIN_POOL_SOFT) fewNotes.push(`${agent}: ${MIN_POOL_SOFT} runs with no failed step`);
    },
    onChanges: (agent, names) => changeNotes.push(`${agent}: ${names.length === 0 ? "none" : names.join(", ")}`),
    onShownLookups: (names) => { shownLookups = names; },
    onSaidOtherwise: (lookups, changes) => { saidOtherwise = { lookups, changes }; },
    onNoCalls: (agent, count) => noCallNotes.push(`${agent} (${count} runs)`),
    onCopies: (count) => { copies = count; },
    useMemory: !args.flags.has("--no-memory"),
    allFailed: args.flags.has("--all-failed"),
    ...(model !== "" ? { model } : {}),
    onProgress: (note) => console.error(`  ${note}`)
  });
  for (const finding of findings) {
    const was = given.get(finding.runId);
    if (was !== undefined && was !== finding.runId) finding.sourceId = was;
  }
  console.log(`Firstfault · ${source} · TrajectDB at ${url} · ${model !== "" ? `rules + ${model}` : "rules only"}`);
  if (storedNotes.length > 0) console.log(`Compared with ${storedNotes.join("; ")}.`);
  if (aloneNotes.length > 0) console.log(`Too few good runs to compare with (${aloneNotes.join("; ")}). For ${aloneNotes.length === 1 ? "that agent" : "those agents"} only the checks that need no good run were made: a step that failed and never recovered, a loop, the same change made twice. CLEAN there says no more than that.`);
  if (fewNotes.length > 0) console.log(`Few good runs to compare with (${fewNotes.join("; ")}). Each of those ${MIN_POOL_SOFT} had only the other ${MIN_POOL_SOFT - 1} to go by, too few for the checks that count what good runs do, so CLEAN for them says little more than: no step failed without recovering, no loop, no change made twice. The other runs of ${fewNotes.length === 1 ? "that agent" : "those agents"} were compared with all ${MIN_POOL_SOFT}.`);
  if (copies > 0) console.log(`${copies} ${copies === 1 ? "run with no failed step is a copy" : "runs with no failed step are copies"} of another run: the same calls with the same arguments and replies under another id, as when one export is loaded in two shapes. A copy is checked like any run, and is not used as a good run for its original.`);
  if (noCallNotes.length > 0) console.log(`No tool call was read in any run of ${noCallNotes.join("; ")}: every step is a message. If the agent used tools, this input records their calls in a shape Firstfault does not read, and nothing about them was checked.`);
  console.log("");
  console.log(terminalReport(findings, args.flags.has("--show-uncertain")));
  const use = modelUseLine(findings);
  if (use !== "") console.log(`\n${use}`);
  const groups = groupFindings(findings);
  if (groups.length > 0) console.log(`\n${groupLines(groups, await errorClusters(db, findings)).join("\n")}`);

  // Which steps count as a change is read from their names, and a name the rules do not know is a lookup to them.
  if (changeNotes.length > 0) console.log(`\nSteps read as changing something, by their names${saidOtherwise.changes.length > 0 ? " or by what the instructions say of them" : ""}. ${changeNotes.join("; ")}. Every other step is read as a lookup, and the checks on a change (made twice, given a value from nowhere, made after an answer good runs never went on from) are not made on a lookup.${shownLookups.length > 0 ? ` ${shownLookups.join(", ")} ${shownLookups.length === 1 ? "is" : "are"} read as a lookup although the name suggests opening a new one: every call was given the reference of the thing itself, which the run already had.` : ""}${saidOtherwise.lookups.length + saidOtherwise.changes.length > 0 ? ` What the runs' instructions or the tools' own descriptions say a step does comes before its name: ${[saidOtherwise.lookups.length > 0 ? `${saidOtherwise.lookups.join(", ")} ${saidOtherwise.lookups.length === 1 ? "is" : "are"} said to read something` : "", saidOtherwise.changes.length > 0 ? `${saidOtherwise.changes.join(", ")} ${saidOtherwise.changes.length === 1 ? "is" : "are"} said to do something` : ""].filter((part) => part !== "").join(", and ")}.` : ""} If a step was read wrongly, check again with --lookups <name> or --changes <name>.`);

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
