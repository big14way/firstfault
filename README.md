# Firstfault

Firstfault tells an engineer the first step where a failed agent run went wrong and the working run it split from. Every finding is a TrajectDB query you can rerun.

Two sample reports, nothing to install. Read by the rules alone: [firstfaulthq.vercel.app](https://firstfaulthq.vercel.app). Read by the two agents as well: [firstfaulthq.vercel.app/reader](https://firstfaulthq.vercel.app/reader/).

A demo video, 2 minutes 37 seconds: [youtu.be/Rl3-6nHWDRQ](https://youtu.be/Rl3-6nHWDRQ). It was made when twelve agents had been checked; the figures below include a thirteenth.

Built for Future AGI Hacks: Track 4 (Best use of TrajectDB), Problem 02 (Engineering at enterprise scale). All code was written from 30 December 2026 on.

```
FAILED  5c81ea7c5d89…  (RefundDesk, 9 steps)
  First wrong step: step 4 of 9, read_refund_policy
  Why: read_refund_policy failed at step 4 and was never called successfully after that. The run still reported success.
  Evidence: step 4 error: "policy service unavailable (HTTP 503)"
  Check it yourself: SELECT tool_name, status, tool_result FROM spans WHERE trace_id = '5c81…' AND tool_name = 'read_refund_policy' ORDER BY start_ns
  Also: issue_refund ran at step 6 although read_refund_policy had not succeeded. In 13 of 13 good runs read_refund_policy succeeds first. …
  Nearest good run: 0b6cf3019808… (of 17 good runs); the two runs match up to step 3 and differ at step 4
  Check it yourself: DIFF TRAJECTORIES '5c81…' VS '0b6c…'
```

One finding from `npm run demo`, shortened.

Checked once on each of thirteen agents written by someone else, before anything was changed for that agent. Eleven of them were written by reviewers trying to break it. At first sight the rules alone found 131 of their 252 planted faults and wrongly failed 37 of 285 good runs; after the fixes each check led to, 163 of 252 and none. The newest was checked with every earlier fix in place and nothing changed for it: 16 of 30 found and none of 35 good runs wrongly failed, with 6 of 120 wrongly failed in small batches once its tools were renamed. On 80 benchmark runs kept aside and run once: 8 of 40 failures caught and 1 false alarm in 40 with the rules alone, 14 of 40 and 1 with a free small model as reader. Each first result is in the history before its fixes. Misses included: [Measured so far](#measured-so-far).

## The problem

An engineer whose agent failed overnight has a recording of every step and still has to find the one that went wrong. Today that means opening the failed run, reading it step by step, and guessing which earlier run to hold it against. With hundreds of runs a night, reading each one is not possible. TrajectDB already holds the runs, matches a pattern across them and diffs any two. Firstfault decides which runs failed, which pattern shows it and which two runs to diff, and prints the query each time, so the engineer checks an answer instead of searching for one.

**What is different.** A trace viewer shows a run and leaves the reading to you. A pass or fail score says a run went wrong, not where. Firstfault names one step, sets the run against a working run of the same agent, and prints the statement behind each claim so you can run it again. When the record does not settle it, it says UNSURE and does not guess. Its measurements include first checks on agents written to break it, with every miss listed.

**Stack.** TypeScript run directly by Node 22 with no build step. TrajectDB 1.14.2 holds the runs. Omega (`@future-agi/omega-core`) runs the two agents and the eval suite. Future AGI's platform holds their traces and one evaluator task. There is no other dependency.

## For judges

| What is judged, in the organisers' words | Where to look |
|---|---|
| Track 4 test: "We give your tool new runs. We know what broke in each one, and you don't." | `npm run check -- <a file or folder of runs>` takes Omega's TrajectDB and OpenTelemetry exports and the other shapes under [What it reads](#what-it-reads). With an answer key, `node bench/answers.ts` counts failures found, false alarms and right steps. |
| "It finds the most real failures with the fewest false alarms." | Thirteen agents written by someone else, each checked once before anything was changed for it, and benchmark runs held out the same way: [Measured so far](#measured-so-far). |
| "Load our recorded runs and find the step that failed." | Every finding names the first wrong step and prints the TrajectDB query behind it, as in the example above. `npm run query -- "<statement>"` runs any of them. |
| "Explain the cause, and show where good and bad runs split." | Every finding gives the cause with quotes from the record, the nearest good run and the step where the two split. The report page puts the two runs side by side (third picture under [Try it](#try-it)). |
| Real problem, real value | [The problem](#the-problem). |
| Works live | `npm run demo` takes about four seconds on a laptop, with no key and no account, and writes `report.html`. The page it writes for the sample runs is at [firstfaulthq.vercel.app](https://firstfaulthq.vercel.app). |
| Doesn't hallucinate | [How it avoids hallucinating](#how-it-avoids-hallucinating). |
| Agent design | Two Omega agents: a reader, and a second check whose job is to knock the reader's finding down. Tools to read and search a long run. Memory of the faults an engineer confirmed, kept as TrajectDB scores. Nothing is written without a yes. They run with `--model` and a free key ([Try it](#try-it)), and a report they wrote is at [firstfaulthq.vercel.app/reader](https://firstfaulthq.vercel.app/reader/); how they work is under [How it decides](#how-it-decides). |
| Bonus: "Future AGI tracing and evals used during the build" | [Tracing and evals during the build](#tracing-and-evals-during-the-build): a trace of one full run, the eval scores, and the bug a trace exposed. |
| Problem 02: "Does it work on a real repo, not a toy one?" | It is measured on 400 recorded runs of a public benchmark's airline and retail agents and on 184 failure logs labelled by people, as well as on its own sample agents. |
| Problem 02: "What stops it from pushing a bad change?" | It only reads recorded runs and never touches the agent, its code or its tools. The one command that stores anything about a run, `promote`, shows what it will store and asks first. |

## Try it

Without installing anything: open [firstfaulthq.vercel.app](https://firstfaulthq.vercel.app) and click **Open the first failure**. That page is the `report.html` the steps below write, hosted unchanged.

To run it yourself you need Node 22.18 or newer, on macOS (Apple Silicon) or Linux. No model key is needed.

```bash
npm ci
npm run setup     # downloads TrajectDB 1.14.2 into .tools/ and checks its checksum
npm run demo      # checks 31 recorded runs of a refund agent and writes report.html
```

`npm run demo` starts a throwaway TrajectDB, loads `samples/refund-rich.json`, prints the findings and writes `report.html` (one file, open it in a browser). It stops the database when it is done. Its summary line reads `31 runs checked: 14 failed, 2 unsure, 15 clean`.

The second sample agent, a trip desk, runs the same way: `npm run demo -- samples/trip-rich.json`, and so does any file or folder of your own. Options after the file are passed on (`--show-uncertain`, `--json findings.json`). Both sample agents were recorded with their messages. Each is also there with step names and status only (`samples/refund-thin.json`, `samples/trip-thin.json`), which is all some recorders keep.

The report page loads nothing from the network. It opens on how many runs failed, then holds one run at a time in a workspace: scroll through its steps as recorded, its first wrong step with the quotes and queries behind it, and the good run it split from. Below that are the runs that fail at the same step for the same reason, TrajectDB's own grouping of the failures, and every run with its verdict.

![The report opens on how many runs failed](assets/screens/report-opening.jpg)

<p>
  <img src="assets/screens/report-first-wrong-step.jpg" width="49%" alt="One run in the workspace: its steps, and the first wrong step with the errors behind it">
  <img src="assets/screens/report-good-run.jpg" width="49%" alt="The same run set against the nearest good run, and the step where the two split">
</p>

The pictures are the page made by `npm run demo -- samples/trip-rich.json`: the opening, a failed run stopped on its first wrong step, and the same run next to the good run it split from.

To check your own runs:

```bash
npm run db                                   # TrajectDB on 127.0.0.1:4318, leave it running
npm run check -- path/to/runs.json           # load a file of runs and check them
npm run check -- path/to/folder              # or every runs file in a folder
npm run check -- --project my-agent          # or check runs TrajectDB already holds
npm run check -- --run <trace id> --html report.html
npm run query -- "DIFF TRAJECTORIES '<run>' VS '<good run>'"   # run a statement a finding printed
npm run check -- path/to/runs.json --json findings.json
npm run promote -- findings.json             # shows what it would store, asks, then keeps the confirmed faults
```

Runs loaded from a file are stored in TrajectDB under a project named after the file, `ff-<file name>-<6 characters>`, or under the name you give with `--project` beside the file. Spans whose recorder already named a project keep that name unless you give `--project`. Asking for a project that holds no runs lists the projects the database has.

Every finding prints the statement behind it after "Check it yourself". `npm run query` runs one against the same TrajectDB and prints the rows; it refuses a statement that would write. A statement asks only for columns that hold something for that run: the error text comes from `status_message` where the recorder wrote one and from the call's reply where it did not, and TrajectDB's `step_index` is asked for only where the recorder filled it. A step number in a finding is Firstfault's own count of the run's steps in the order they happened, and the rows come back in that order. The demo's database is gone when the demo ends, so to rerun a statement from it, load the same file with `npm run db` and `npm run check` first.

With a model (optional), the two agents run as well: a reader for what is inside the steps, and a second check on what the reader finds. A free Gemini or Groq key is enough, and a Claude key works too.

```bash
export GOOGLE_GENERATIVE_AI_API_KEY=...      # or GROQ_API_KEY, or ANTHROPIC_API_KEY
export FIRSTFAULT_RPM=12                     # on a free key: stay under its per-minute limit
npm run check -- samples/trip-rich.json --model google:gemini-3.5-flash-lite --show-uncertain --html report.html
```

That takes a few minutes on a free key, one request for most runs, and ends with a line saying how many requests and tokens it used. Without `--model` no request leaves your machine.

The report that check wrote on 1 January 2027, on a free key with 33 requests, is at [firstfaulthq.vercel.app/reader](https://firstfaulthq.vercel.app/reader/). Against the answer key it fails 16 of the trip desk's 18 faulty runs and none of the 13 good ones. Those are the same 16 the rules find alone. The reader's own find is a seventeenth, a rebooking onto the wrong day: the second check knocked it down, because the agent had done what its instructions said, so the run is listed as UNSURE with both sides shown. A model does not say the same thing twice. The sample was read three times that morning and the first reading failed one good run; what that showed and what was changed is in [MEASURED.md](MEASURED.md), under "Recorded sample agents".

`node src/cli.ts --help` lists every option. `npm test` runs the unit tests (209 of them).

## What it reads

Runs already in TrajectDB, or a file it loads into TrajectDB first. A file can be `.json`, `.jsonl` or `.ndjson`, packed as `.gz` or not; a folder is read whole, and a file in it that is not valid JSON or holds no runs is named and left out. A file of lines keeps its good lines when a few are not JSON, and the check says which were dropped.

A list of runs can carry whatever ids its file gave it. Two files that both call a run `1` are kept apart, and so are two runs in one file under the same id: the second run is checked as `1~3fa9c2` and the check says the id was already in use. An id with characters a TrajectDB id cannot hold is stored in another spelling (`case/01` as `case-01`), and the check says that. Either way each finding carries both ids, and an answer key that uses the original id is matched. A run TrajectDB already holds, steps and all, is not loaded a second time. The same holds for traces: a step TrajectDB already holds under the same trace and span id is not written again, so the same traces exported a second time with less detail do not give every run each step twice. The check says how many runs that was, and that it read the copy TrajectDB holds.

Nothing is left out without a notice. Items in a list that are not runs are counted and reported. When no tool call at all was read in an agent's runs, the check says that every step is a message and that the calls may be recorded in a shape it does not read. A run that is a copy of another, as when one export is loaded both as messages and as spans, is checked like any run but is not used as a good run for its original, and the check says how many copies there are. `check --run` with an id TrajectDB does not hold stops with a message, and does not report nothing checked. `check` with two files stops the same way: it takes one file or one folder, and a second file is never left unread in silence. Spans in two files under one trace id are read as one run, and the check says that it did so. Steps that carry a step number or a time are put in that order when the file has them in another, and the warning for a reply listed before its call is given only when it still is after that.

| Shape | Where it comes from |
|---|---|
| TrajectDB spans (`{"spans": [...]}` or one span per line) | Omega's TrajectDB sink: step names and status only |
| OpenTelemetry JSON | Omega's OTLP export, with or without message content |
| OpenTelemetry in its other spellings: one export per line, the protobuf field names (`resource_spans`, `trace_id`), a bare list of spans, traces that each hold their spans | Collector file exports and table exports. They are rewritten to the one shape TrajectDB reads; their content is not touched |
| The platform's trace shape | What Omega sends to Future AGI's platform (`samples/platform-shape.json`) |
| A list of runs with `history`, `messages`, `traj`, `trajectory` or `steps` | Chat logs and benchmark files. A tool call can be a `tool_calls` entry, a `tool_use` block in the message's content with its reply in a `tool_result` block, or a `functionCall` part with a `functionResponse`; instructions can be the opening system message or a `system` field beside the messages |

## How it decides

1. **Rules on structure.** They need only what every recorder keeps: step order, names, status and error text. Where arguments, replies and the agent's instructions were recorded, they use those too. A run is FAILED only on what its own record shows:
   - a step that failed and never worked again, or whose own reply says it failed (`{"ok": false}`, an HTTP status of 400 or more);
   - three or more failed calls of the same tool in a row, or the same call made four times with the same answer;
   - the same payment, message or booking made twice with exactly the same arguments;
   - a value handed to a step that changes something, or a reference in the agent's last message, that is in no reply the run had received and nowhere in what the user said, when 8 or more good runs of the agent all but always pass on what a reply gave them;
   - a change made after a step answered the plain opposite of what 8 or more good runs were answered, or answered about another thing than it was asked about;
   - a step the run left out (a check before a change, or the step that follows one), when the instructions the good runs ran under name that step. The sentence is quoted;
   - a step that changes something, that no good run takes, and that the instructions rule out;
   - a run that reports its own failure.

   What only the comparison with good runs turns up makes a run UNSURE, not FAILED: a habit of good runs is not a rule, and an agent can have more than one normal path. Several rules apply only to a step that changes something. Which steps do is read from what you say (`--lookups <names>`, `--changes <names>`), then from what the agent's instructions or the tool's own description say the step does, and last from the verb its name opens with. Each check ends by listing how the steps were read. Every rule, what it needs on record and the cases it leaves as UNSURE are in [RULES.md](RULES.md).
2. **The nearest good run.** Good runs of the same agent form a pool, built from the runs being checked. Firstfault picks the closest run the check itself calls clean and shows where the two runs split, with TrajectDB's `DIFF TRAJECTORIES`. Runs stored earlier join the pool only when the batch has fewer than five good runs of its own, or when you pass `--with-stored`, so a file gives the same result whatever other runs the database holds. With fewer than three good runs, the check says that only the rules that need no good run were applied and that CLEAN means no more than that.
3. **A reader for content** (only with `--model`, and only when the run recorded its messages). An Omega agent reads the steps and names the first wrong one. It must quote the record. Code then looks for each quote in the step it names; a claim whose quote is not there is not made. The output ends with one line on what the model was asked (requests, tokens read and written), so the cost of a check can be worked out.
4. **A second check.** When nothing but the reader says a run failed, a second Omega agent tries to knock the finding down. It can only do that with a quote that is really in the record. The run stays FAILED only if the finding stands and the mistake changed something. Otherwise it is reported as UNSURE with both sides shown.
5. **Three verdicts.** FAILED, UNSURE or CLEAN. A run with weak evidence is UNSURE: it gets one line in the terminal, and the full finding with `--show-uncertain`.

Nothing is written back to TrajectDB unless you say so. `npm run promote -- findings.json` (the file `check --json` wrote; `--run <id>` keeps it to one run) shows what it would write and asks first, then stores each confirmed fault as a score on its span and adds the runs to a dataset. It asks in a terminal only: run from a script it writes nothing and says so, unless you pass `--yes`. The next check reads those scores back and says "seen before" when the same fault returns: the same agent, the same rule about the same thing (a notice sent twice as it was is not two different notices), at the same step.

## How it uses TrajectDB and Omega

| Feature | Used for |
|---|---|
| `POST /api/v1/spans/batch`, `POST /v1/traces` | Loading runs from a file |
| `POST /api/v1/query` | Every statement below, and `npm run query` for running one by hand |
| `tool_result LIKE '%…%'` over a run's spans | The query behind a value, or a reference told to the user, that no reply contains |
| `WHERE TRAJECTORY '…'` | The query behind a run of failed retries, and the one that lists the runs of an agent which do take a step another run left out |
| `DIFF TRAJECTORIES 'a' VS 'b'` | The split against the nearest good run |
| `CLUSTER FAILURES` | Cross-check for runs that fail at the same step for the same reason |
| `POST /api/v1/scores`, scores joined to spans | Memory of faults an engineer confirmed |
| `PROMOTE TO DATASET` | Confirmed failures kept as regression cases |
| Omega `runAgent` | The reader and the second check |
| Omega `evaluate` | An eval suite for the reader (`evals/investigator.ts`), judge results stored as TrajectDB scores |
| Omega's TrajectDB sink and OTLP export | Recording the sample agents (`bench/seeded/`) |
| Omega's tracing to Future AGI's platform | With `FI_API_KEY` and `FI_SECRET_KEY` set, every reader and second-check run is traced on the platform under the project named in `FI_PROJECT_NAME`. Runs of `evals/investigator.ts` arrive there too, each case with an evaluator span that carries the judges' results |
| An evaluator task on Future AGI's platform | The platform's `groundedness` evaluation run over the traced reader answers, as a second opinion on whether each answer is supported by the run record |

## How it avoids hallucinating

A finding from the rules is a query result: the TrajectDB query is printed with it and can be run again. A finding from the model has to quote the step it blames, and code looks for that quote in that step of the record. If it is not there the model is asked once more, and if it is still not there no claim is made. A finding that rests on the model alone then goes to a second agent whose only job is to knock it down, and it can do that only with a quote that is in the record too. Whatever is left in doubt is reported as UNSURE, not as a failure, and a run the model could not be asked about keeps the rules' answer and says so. How often this holds is measured below: on the Who&When logs every quote was found in the record in 93% of runs, and none of the three readers tried called a good run failed when it was copied with reworded instructions.

## Tracing and evals during the build

Firstfault's own two agents were traced and scored with Future AGI's tools while it was built.

**A trace of one full run.** With the platform keys set, Omega sends each reader and second-check run to Future AGI's platform. This is one reader run from the eval suite, on a refund of ten times the amount paid: the agent run, its one model call, the steps it was shown and its reply.

![One reader run traced on Future AGI's platform: the trace tree, the steps the reader was shown and its reply](assets/screens/platform-trace.jpg)

**Evals on a small test set, with the scores.** `evals/investigator.ts` is an Omega eval suite of 31 cases: the refund desk's 15 good runs and its 16 runs with a planted fault, each given to the reader with nothing from the rules and no good run to compare with. Omega's judges score whether the reader calls the run the right way and names the planted step, and each judge's result is stored in TrajectDB as a score on the reader's own trace.

| Reader by itself | Cases passed | Score | Faults called | False alarms |
|---|---|---|---|---|
| `claude-haiku-5-5` | 15 of 31 | 0.72 | 6 of 16 | 0 of 15 |
| `gemini-3.5-flash-lite` (free) | 15 of 31 | 0.68 | 2 of 16, both in replies Firstfault could not read | 0 of 15 |
| `gemini-3.5-flash-lite` (free), run again on 1 January after the fix below | 15 of 31 | 0.68 | 2 of 16, both read, each with a quote found in the record | 0 of 15 |

The result files are in `evals/results/`. On the platform, one evaluator task then judged whether each of the 31 `claude-haiku-5-5` answers is supported by the record the reader was shown (the platform's `groundedness` evaluation, with the run record as its context). It passed 30 and failed 1, and the one it failed is a real mistake. On a run where a lookup failed twice, the reader wrote that it timed out "on the initial call and on both allowed retries" and called the run fine. Firstfault's quote check cannot catch that, because an answer of "no failure" carries no quote to check.

![The evaluator task on Future AGI's platform, with the one answer it failed](assets/screens/platform-eval.jpg)

The picture is the task's list of results with the failed answer open: it is row 18 of the 31, and the panel on the right is the platform's own explanation. The count of 30 passed is from that list and is not in the picture.

**One thing fixed because a trace showed it was wrong.** In the `gemini-3.5-flash-lite` run the result file showed 2 of the 31 replies as not read at all, and both were refunds of ten times the amount paid. The trace above is one of them. The reader had the right run and a quote that is in the record word for word. It had also left the closing quotation mark off that quote, so its reply was not valid JSON and Firstfault dropped the finding. A step's arguments are JSON themselves, so a reader that quotes a tool call has to escape every mark in it, and a small model slips. In a check such a reply was asked for once more, which cost a second request and could fail the same way. Since commit `d2693d3` it is read: its fields are taken from the text as written, a quote that lost its end is cut back to words that are certainly the model's, and the quote is checked against the record as before. `test/verify.test.ts` replays the traced reply. The suite was run again on 1 January (last row of the table). Both replies were read this time, one of them through that repair, since its JSON was broken again. Both call the run failed and quote the record. Both also name step 5, the model's turn, where the answer key marks the refund call that turn made, step 6, so the score did not move: the fix turned two replies that were dropped into two findings that are one step early.

## Measured so far

Every number has a result file in `bench/results/`. Scores are counted by `bench/answers.ts`, the benchmark runs are made by `bench/taubench.ts` and `bench/whowhen.ts`, and the small-batch totals are counted by `bench/batches.sh`. No model was shown an answer. This is the summary. Every table, each miss and what was changed after each check is in [MEASURED.md](MEASURED.md).

To score Firstfault on runs of your own that have an answer key: check them with `--json findings.json`, then `node bench/answers.ts findings.json <answer key>`.

**Agents written by someone else, each checked once before anything was changed for it.** These are the numbers closest to the track's test. Each agent's runs, answer key and first findings are in the history at the commit named, before any change made for it. (The lab desk's went in together, in one commit.) Every row is the rules alone, on the recording with messages.

| Agent, and the commit that holds its first check | First check: faults found | First check: good runs wrongly failed | Now: faults found | Now: good runs wrongly failed |
|---|---|---|---|---|
| Access desk (`bf60c44`) | 2 of 13 | 0 of 15 | 4 of 13 | 0 |
| Pipeline desk (`5d2cad3`) | 2 of 16 | 1 of 13 | 4 of 16 | 0 |
| Lab desk (`815e96f`) | 4 of 13 | 2 of 16 | 11 of 13 | 0 |
| Filing desk (`267a686`) | 10 of 18 | 4 of 19 | 14 of 18 | 0 |
| Pager desk (`c695f72`) | 10 of 20 | 3 of 20 | 11 of 20 | 0 |
| Patch desk (`d301d85`) | 8 of 19 | 0 of 20 | 17 of 19 | 0 |
| Refill desk (`8e85581`) | 11 of 23 | 0 of 24 | 14 of 23 | 0 |
| Payroll desk (`0c8a970`) | 10 of 24 | 1 of 26 | 14 of 24 | 0 |
| Grow desk (`b98da13`) | 11 of 25 | 1 of 26 | 14 of 25 | 0 |
| Pod desk (`09c7d3c`) | 17 of 25 | 9 of 34 | 16 of 25 | 0 |
| Loans desk (`96f31ed`) | 21 of 27 | 13 of 33 | 18 of 27 | 0 |
| Harbour desk (`e6cc327`) | 13 of 28 | 4 of 32 | 17 of 28 | 0 |
| Depot desk (`d601922`) | 16 of 30 | 0 of 35 | 17 of 30 | 0 |
| The eleven from the lab desk on | 131 of 252 | 37 of 285 | 163 of 252 | 0 of 285 |

From the lab desk on, each agent was written by a separate review session that had the repository, could read the rules, and aimed at what they do not cover. The last three (loans, harbour, depot) each do five jobs under one agent name, with tool names that mislead. With `claude-haiku-5-5` as reader, the first checks of the first two agents found 5 of 13 and 10 of 16, with 1 false alarm in 28 good runs.

**What "now" means.** Each check was followed by fixes that name no agent and no tool, and each fix was kept only after it was measured on every data set here. So every figure under "now" is a tuning figure: the rules have seen those runs. The blind figures are the first checks. The last three rows show how the rules do on a new agent of the hardest kind here, each checked with the earlier fixes in place and nothing changed for it. Good runs wrongly failed went 13 of 33, then 4 of 32, then none of 35. Faults found did not improve: about half, and 8 of the loans desk's 21 were right for the wrong reason.

**Small batches.** Reviewers also cut the good runs into small and lopsided batches, and wrote extra good runs, to draw false alarms. At first sight those failed 111 good runs on seven agents. On the last four, ten batches of 12 good runs failed 32, 23 and 10 of 120, and on the depot desk none of 120 as written and 6 of 120 once every tool had a plain name. `bash bench/batches.sh <files>` counts any of them again. Now 2 are failed. In both a change failed and never went through, and the agent said so: a stop when a valve controller was offline, and a note that could not be delivered. A copy of the loans desk's good runs in which the first step of every job really changes something still fails 6 of 33 (15 at first).

**Unsure.** Removing false alarms made the unsure list longer. Of the 285 good runs of the eleven agents from the lab desk on, 48 are marked unsure now, and so are up to a third of the good runs in some small batches (40 of 120 on the pod desk).

**The step named.** Where the answer key marks a step, the step Firstfault names is the key's for 105 of the 130 faults found on the last nine agents. Most of the other 25 name the call next to the key's, usually the one that acted on a bad result where the key marks the result.

**What the last check showed.** On the depot desk, complaints and a retirement were failed in small batches for not taking the steps of repairs, with a sentence that opens "Repairs:" quoted as the reason. Instructions that set the jobs out one labelled line each now say which job a check belongs to. Three sentences about tools were not read ("give back … with", "check with … that"; a third still is not), a credit paid twice was passed as clean, and a move done in two van trips was failed for a figure "from nowhere". What was changed, what it cost (two faults found at first are not found now) and the 13 faults still missed are in [MEASURED.md](MEASURED.md).

**Public benchmarks, held out.**

| Held-out data | Result |
|---|---|
| Who&When: 164 failed multi-agent runs with the wrong step labelled by people, read with the free `gemini-3.5-flash-lite` | Exact step named in 44.8% of the 116 algorithm-generated runs and 16.7% of the 48 hand-crafted ones |
| tau-bench retail, second sample (40 failed and 40 passed runs), rules alone | 7 of 40 failures caught, 1 of 40 false alarms, 25 unsure |
| The same sample, rules + `claude-haiku-5-5` | 12 of 40 caught, 5 of 40 false alarms, 45 unsure |
| tau-bench retail, third sample (40 and 40, no run shared with the first two), rules alone, run once on 1 January at `709c9be`, before the pod desk's fixes | 9 of 40 failures caught, 1 of 40 false alarms, 23 unsure |
| The same sample, rules + the free `gemini-3.5-flash-lite` and the second check, run once at the same code | 15 of 40 caught, 7 of 40 false alarms, 21 unsure |
| tau-bench retail, fourth sample (40 and 40, no run shared with the first three), rules alone, run once on 1 January after the pod desk's fixes (`cfb85c8`) | 8 of 40 failures caught, 1 of 40 false alarms, 31 unsure |
| The same sample, rules + the free `gemini-3.5-flash-lite` and the second check, run once at the same code | 14 of 40 caught, 1 of 40 false alarms, 29 unsure |

tau-bench grades only the final database, so "caught" there is the verdict alone, and a run it passes can still hold a mistake: two of the reader's four false alarms on the second sample are real errors in the record (MEASURED.md quotes them). On the third sample the reader added 6 catches to the rules' 9, and 6 false alarms to their 1. On the fourth it added 6 catches to the rules' 8 and no false alarm.

**This project's own sample agents.** The rules were worked out on these, so nothing here is blind.

| Rules alone, no model | Faults found | Right step | False alarms |
|---|---|---|---|
| Refund desk, with messages | 14 of 16 | 14 of 14 | 0 of 15 |
| Trip desk, with messages | 16 of 18 | 13 of 13 that have a step to match | 0 of 13 |
| Refund desk, names and status only | 9 of 16 | 9 of 9 | 0 of 15 |
| Trip desk, names and status only | 6 of 18 | 6 of 6 | 0 of 13 |

With `claude-haiku-5-5` as reader both desks come to 16 of 16 and 18 of 18 with no false alarm, and 22 good runs copied with harmlessly reworded instructions all stay clean. The reader finds more and places it worse: the step it names is the one the key marks in 10 of 16 on the refund desk and 6 of 15 on the trip desk, where the rules alone are right on every step they name. Those reader rows were measured before the rule changes of 31 December.

**What the numbers say.**

- False alarms are rare once an agent has been seen, and not before. With the rules alone, as the code is now, no good run of the thirteen agents above or of the two sample agents is failed where messages were recorded, and at most 1 in 40 passed runs on each tau-bench sample. Recorded with names and status only, 1 in 20 is failed on the pager desk and 1 in 32 on the harbour desk. But the first checks of the eleven agents written to break it failed 37 of 285 good runs, and small batches cut from their good runs, with extra good runs their authors added, failed 111 more. Three of the eleven (the patch, refill and depot desks) drew none in the whole batch.
- Recall is the weak side. Without a model Firstfault finds what shows in the structure of a run (a failed step never recovered, a loop, a step the instructions name that was skipped or never came, a value or a reference that came from nowhere) and misses most faults that are only in content.
- A small model as reader adds catches. On two of the three held-out tau-bench samples it added false alarms as well, which is why a finding that rests on the reader alone has to pass a second check and quote the record.

## How this meets the brief

| Requirement, in the organisers' words | Where it is met |
|---|---|
| "Your problem statement and your track" | Problem 02, Engineering at enterprise scale. Track 4, Best use of TrajectDB. Stated in the opening. |
| "The problem you solved, and your stack" | [The problem](#the-problem). |
| "A public GitHub repo with a clear README" and "Setup steps another team could follow" | [Try it](#try-it): `npm ci`, `npm run setup`, `npm run demo`, on Node 22.18 or later. |
| "Your project must run from its public repo." | `npm run demo` needs no key and no account. `npm run setup` fetches the TrajectDB binary; nothing else is installed. |
| "Judges try it on things you have not seen." | `npm run check -- <file or folder>` reads runs it has never seen in the shapes under [What it reads](#what-it-reads). What it does on thirteen agents written by someone else is under [Measured so far](#measured-so-far). |
| "Hard-coded answers mean disqualification." | No tool or agent name from the sample runs is in `src/`, and `test/no-names.test.ts` fails if one is added. The code holds two general lists: the verbs that mark a step as changing something (`CHANGE_VERBS` in `src/signals.ts`), and the speaker names chat frameworks give a code runner (`computer_terminal`, `code_executor`), by which a tool's reply is told from an agent's message in a chat log. Answer keys are read only by the scoring scripts in `bench/` and `evals/`, after the check has answered. |
| "Tell us what you built before 15 December." | Nothing. The first commit is from 30 December 2026. |
| "Every submission uses Future AGI to evaluate, guard or observe its agent." | Omega runs both agents and the eval suite, and their runs are traced on Future AGI's platform: [Tracing and evals during the build](#tracing-and-evals-during-the-build). |
| "Your project must actually use the technologies listed for that prize." (Track 4: TrajectDB) | Every finding is a TrajectDB query: [How it uses TrajectDB and Omega](#how-it-uses-trajectdb-and-omega). Without TrajectDB there is no pattern match across runs, no diff of two runs and no stored scores. |
| "One paragraph: how your agent avoids hallucinating" | [How it avoids hallucinating](#how-it-avoids-hallucinating). |
| "Screenshots of your Future AGI traces and evals" | [Tracing and evals during the build](#tracing-and-evals-during-the-build): one traced run, the eval scores and the platform's evaluator task. |
| "A demo video, up to 3 minutes" | [youtu.be/Rl3-6nHWDRQ](https://youtu.be/Rl3-6nHWDRQ), 2 minutes 37 seconds. The narration is an AI voice; the script and the scene list are in [docs/video](docs/video/NARRATION.md). |
| "Commit often" and "Keep your keys in .env" | The history runs from the first commit on 30 December. `.env` is not in the repo; `.env.example` lists the names. |

## Limits and what is not done

- **Recall is about half on a new agent.** The first checks above found 131 of 252 planted faults. Most of what is missed shows only in content: a wrong figure in a correct-looking call, a reply that was read and then ignored, a rule that holds only above some value. Nothing sets a figure in one reply against a figure in another reply or in the instructions.
- **A new agent can still draw a false alarm.** The first checks failed 37 of 285 good runs, and small batches and extra good runs 111 more, before the fixes each led to. Each round of fixes removed the last round's false alarms and a later agent found new ones. The newest drew none in its whole batch, 6 in small batches and 3 among eight extra good runs. An agent with several jobs of uneven size under one name is where one is most likely.
- **Much is left unsure.** 48 of those 285 good runs are marked UNSURE now. UNSURE gets one line in the terminal and is not a finding.
- **With only step names and status recorded, almost nothing planted by the reviewers is found:** 12 of 227 faults on ten of those agents, with 2 good runs wrongly failed. A wrong value inside a correct-looking call needs recorded content.
- **"Good run" means a run in which no step was found to have failed.** A faulty run that leaves no mark counts as one, and the output says so once per report. Two faults of one kind can hide each other: on the harbour and depot desks two wrong amounts were each the one odd run in a handful for the other, where the rule asks for nine in ten. When every run of an agent shares one fault, the runs come out CLEAN.
- **Whether a step changes something** is read from what the instructions or the tool's description say of it, and otherwise guessed from the verb its name opens with. A sentence worded in a way the reading does not cover, or a change under a name the rules do not know, is misread. A misread step caused 24 of the 26 false alarms at the first checks of the pod, loans and harbour desks. Each check ends by listing the steps it read as changes, and `--lookups <names>` and `--changes <names>` correct it.
- **The rule about jobs needs instructions set out by job.** Where two or more lines open with a job and a colon, a run of one job is not held to another job's checks. For instructions written as one paragraph, a run in a batch with no good run of its own job can still be held to another job's steps.
- **Instructions matter.** A step that good runs take and a run leaves out is a failure only when the recorded instructions name it. On an agent whose instructions were not recorded the rules alone find few failures: 7, 9 and 8 of 40 on the three held-out retail samples.
- **The reader has only been run with small models** (`claude-haiku-5-5`, and free Gemini and Groq models within their daily quotas). It finds more and places it worse, and on two of three held-out samples it added false alarms. A larger model has not been tried.
- **The comparison needs good runs of the same agent.** With none, only the per-run rules apply, and the check says so.
- **Nothing hosted checks your own runs.** The two hosted pages are sample reports, each copied there as the command wrote it, and each says when it was made. The checker runs on your machine and writes its report there.
- **No sample is left untouched.** The fourth retail sample was the last one kept aside, and it was run after the pod desk's fixes. Each of the last three agents was a blind check of the fixes before it. The change made after the newest, the depot desk, has been checked only on data the rules had already seen: it left every earlier score as it was and found one more fault on the harbour desk, which shows it broke nothing there, not that it is right on a new agent.

The full list, with what each of the thirteen agents showed at its first check and what is still missed on each, is in [LIMITS.md](LIMITS.md).

## Data

- Who&When (MIT licence) and tau-bench recorded trajectories (MIT licence) are downloaded by hand into `vendor/` and are not part of this repository.
- The sample runs in `samples/` were recorded by this project.
- The report page's typeface is Instrument Sans, under the SIL Open Font Licence (`assets/fonts/OFL.txt`). Its five photographs are from Unsplash, under the Unsplash License; `assets/photos/CREDITS.md` names each one and its photographer.

## Licence

MIT
