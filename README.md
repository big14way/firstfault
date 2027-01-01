# Firstfault

Firstfault tells an engineer the first step where a failed agent run went wrong and the working run it split from. Every finding is a TrajectDB query you can rerun.

Two sample reports, nothing to install. Read by the rules alone: [firstfaulthq.vercel.app](https://firstfaulthq.vercel.app). Read by the two agents as well: [firstfaulthq.vercel.app/reader](https://firstfaulthq.vercel.app/reader/).

A demo video, 2 minutes 30 seconds: [youtu.be/vSbNexSd7HM](https://youtu.be/vSbNexSd7HM). It was made before the eleventh outside agent was checked: what it says about no good run being wrongly failed holds for the ten agents it counts, not for the eleventh below.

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

Checked once on each of eleven agents written by someone else. With a small model as reader on the first two: 15 of 29 planted faults found, 1 false alarm in 28 good runs. With the rules alone on the next eight, which reviewers wrote to break it: 81 of 167 found, 20 false alarms in 185 good runs; after the fixes each check led to, 106 of 167 and none. Further batches that reviewers wrote or cut to draw false alarms failed 69 good runs on four of those agents, 1 now. The eleventh, a loans desk with five jobs and tool names that mislead, was checked after the last change to the rules and nothing has been changed for it: 21 of 27 found, and 13 of 33 good runs wrongly failed. On 80 benchmark runs kept aside until that last change: 8 of 40 failures caught and 1 false alarm in 40 with the rules alone, 14 of 40 and 1 with a free small model as reader. Each first result is in the history before its fixes. Misses included: [Measured so far](#measured-so-far).

## The problem

An engineer whose agent failed overnight has a recording of every step and still has to find the one that went wrong. Today that means opening the failed run, reading it step by step, and guessing which earlier run to hold it against. With hundreds of runs a night, reading each one is not possible. TrajectDB already holds the runs, matches a pattern across them and diffs any two. Firstfault decides which runs failed, which pattern shows it and which two runs to diff, and prints the query each time, so the engineer checks an answer instead of searching for one.

**What is different.** A trace viewer shows a run and leaves the reading to you. A pass or fail score says a run went wrong, not where. Firstfault names one step, sets the run against a working run of the same agent, and prints the statement behind each claim so you can run it again. When the record does not settle it, it says UNSURE and does not guess. Its measurements include first checks on agents written to break it, with every miss listed.

**Stack.** TypeScript run directly by Node 22 with no build step. TrajectDB 1.14.2 holds the runs. Omega (`@future-agi/omega-core`) runs the two agents and the eval suite. Future AGI's platform holds their traces and one evaluator task. There is no other dependency.

## For judges

| What is judged, in the organisers' words | Where to look |
|---|---|
| Track 4 test: "We give your tool new runs. We know what broke in each one, and you don't." | `npm run check -- <a file or folder of runs>` takes Omega's TrajectDB and OpenTelemetry exports and the other shapes under [What it reads](#what-it-reads). With an answer key, `node bench/answers.ts` counts failures found, false alarms and right steps. |
| "It finds the most real failures with the fewest false alarms." | Eleven agents written by someone else, each checked once before anything was changed for it, and benchmark runs held out the same way: [Measured so far](#measured-so-far). |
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

`node src/cli.ts --help` lists every option. `npm test` runs the 198 unit tests.

## What it reads

Runs already in TrajectDB, or a file it loads into TrajectDB first. A file can be `.json`, `.jsonl` or `.ndjson`, packed as `.gz` or not; a folder is read whole, and a file in it that is not valid JSON or holds no runs is named and left out. A file of lines keeps its good lines when a few are not JSON, and the check says which were dropped.

A list of runs can carry whatever ids its file gave it. Two files that both call a run `1` are kept apart, and so are two runs in one file under the same id: the second run is checked as `1~3fa9c2` and the check says the id was already in use. An id with characters a TrajectDB id cannot hold is stored in another spelling (`case/01` as `case-01`), and the check says that. Either way each finding carries both ids, and an answer key that uses the original id is matched. A run TrajectDB already holds, steps and all, is not loaded a second time. The same holds for traces: a step TrajectDB already holds under the same trace and span id is not written again, so the same traces exported a second time with less detail do not give every run each step twice. The check says how many runs that was, and that it read the copy TrajectDB holds.

Nothing is left out without a notice. Items in a list that are not runs are counted and reported. When no tool call at all was read in an agent's runs, the check says that every step is a message and that the calls may be recorded in a shape it does not read. A run that is a copy of another, as when one export is loaded both as messages and as spans, is checked like any run but is not used as a good run for its original, and the check says how many copies there are. `check --run` with an id TrajectDB does not hold stops with a message, and does not report nothing checked. Spans in two files under one trace id are read as one run, and the check says that it did so. Steps that carry a step number or a time are put in that order when the file has them in another, and the warning for a reply listed before its call is given only when it still is after that.

| Shape | Where it comes from |
|---|---|
| TrajectDB spans (`{"spans": [...]}` or one span per line) | Omega's TrajectDB sink: step names and status only |
| OpenTelemetry JSON | Omega's OTLP export, with or without message content |
| OpenTelemetry in its other spellings: one export per line, the protobuf field names (`resource_spans`, `trace_id`), a bare list of spans, traces that each hold their spans | Collector file exports and table exports. They are rewritten to the one shape TrajectDB reads; their content is not touched |
| The platform's trace shape | What Omega sends to Future AGI's platform (`samples/platform-shape.json`) |
| A list of runs with `history`, `messages`, `traj`, `trajectory` or `steps` | Chat logs and benchmark files. A tool call can be a `tool_calls` entry, a `tool_use` block in the message's content with its reply in a `tool_result` block, or a `functionCall` part with a `functionResponse`; instructions can be the opening system message or a `system` field beside the messages |

## How it decides

1. **Rules on structure.** They need only what every recorder keeps: step order, names, status and error text. A run is FAILED only on what its own record shows:
   - a step that failed and never worked again, when the run got no further or went on to a step that good runs take once it has worked. A call the recorder marked as successful counts as failed when its own reply says so: `{"ok": false}`, an `error` field or a list of `errors`, an HTTP status of 400 or more, a reply that opens with "Error" or "Failed to". From a step that changes something, `{"status": "failed"}`, `{"status": "rejected"}`, `{"state": "not_created"}` and `{"saved": false}` count as well, unless the step was asked to set that very outcome (a request closed as declined); from a lookup the same words describe the thing looked up, so they do not. With arguments recorded, a call that failed, failed again when repeated as it was and never went through is such a step even when the tool worked later with other arguments: one day of five that never loads;
   - three or more failed calls of the same tool in a row, or the same call made four times with the same answer. Asking again until the answer changes (a job polled while it runs) is waiting, and is not counted;
   - with recorded arguments, the same payment, message or booking made twice with exactly the same arguments;
   - with recorded arguments, a value handed to a step that changes something (the amount of a refund, the result written to a record) that is in no reply the run had received and nowhere in what the user said, when 8 or more good runs of the agent all but always pass on a value a reply gave them. The finding prints a query that returns that call and every reply holding the value: no reply from before the call is among them, though a later one can repeat what it was given. A figure that is the sum or difference of two figures the run had been given, or one of them rounded, may have been worked out (what was left to deliver, two months in one payment): the finding names the figures and the run is UNSURE. The same holds for a figure or a reference given to a step that only looks something up (a dose worked out from a moisture no sensor reported), where the user's value written another way counts as given; a name or a date given to a lookup that is nowhere earlier makes the run UNSURE, because an agent can rightly work one out from what it was told (an airport for a city);
   - with recorded messages, a reference the agent gives in its last message (a filing number, an order id, a number written with a `#`) that is in no reply the run had received, in no call it made and nowhere in what the user said, when 8 or more good runs of the agent give a reference and all but always have it from earlier in the run;
   - with recorded replies, a change made after a step answered the plain opposite of what good runs were answered (`"state": "unhealthy"` where 8 or more good runs all got `"healthy"`, `false` where they got `true`, `"failed": 3` where they got `0`, `"passed": 0` where they got more), when good runs make that change only after that step. Only fields that hold true, false, a single word or a whole number are read, and a number only as nought or not; a count whose name does not say how the call went (`"found": 0`) makes the run UNSURE, as does any other answer that no good run got;
   - a step the run left out (a check before a change, or the step that follows one), when the instructions the good runs ran under name that step. The sentence is quoted. Instructions are read from the span attributes that carry them, or from the system message a list of messages opens with. A check counts against the step that changes something, not against a lookup made without it. A sentence that asks for the step only in some cases ("pay the fee before filing, unless the matter has a fee waiver") makes the run UNSURE, not FAILED. The conditions known are if, when, whenever, unless, except, in case, where and only for or when; a condition worded another way is read as none. A sentence that asks for a check "after any change" (or after each or every one) asks for it once the run has made a change that good runs follow with that check, and for nothing in a run that changed nothing. It asks for the check after the last such change as well as the first: a run that edits, tests, edits again and goes on without testing is FAILED at the step it went on to. A "not" inside the condition ("if the ticket does not say what is wrong, ask …") belongs to the condition and does not turn the sentence into a ban;
   - a step that changes something and that no good run takes, when the instructions rule it out by its verb ("a person merges it, never you" for `merge_pull_request`). The sentence is quoted. Five or more good runs are needed;
   - a run that reports its own failure.

   A lookup that says the thing the user asked about does not exist, after which the agent says so and does nothing more, is the agent doing its job and is not a failure. Without the arguments on record Firstfault cannot tell whose mistake the missing thing was, and the run is UNSURE.

   A request that a tool turns down is UNSURE as well, in two cases, because the record cannot show whether stopping was right. One: every value in the refused call is in what the user said, that call is the run's last step, the run changed nothing, and the agent told the user the job was not done. Two: the one step after the refusal is a tool the instructions ask for only in some cases ("if you cannot fix it, call …"), the run changed nothing else, and the agent told the user. A refused call built from values in earlier replies, after which the agent simply stops, is FAILED: on recorded runs of a real agent that was a failed task more often than not (the wider rule was tried and turned 7 of 16 true findings on two retail samples into unsure). A reply that says the tool itself broke (a timeout, a 503) is still a failure.

   What only the comparison with good runs turns up makes a run UNSURE: a step left out or done twice that no recorded instruction asks for outright (a sentence that asks for it only in some cases is quoted as that), a step good runs take again after a change when the run had taken it before the change and no sentence asks for it again, a record that ends on a call with no reply, or on a lookup, with no message from the agent after it where good runs end on the agent's own message (the run was cut off, or its recording was), a failed step the run got round (an exchange is refused and a return goes through, or a notice that bounced by email goes by post), or a value taken from the user's own words where good runs take it from a reply (the customer's figure for a refund). A habit of good runs is not a rule, and an agent can have more than one normal path: a step is expected of a run only when good runs that share its path take it, a check that only some paths make is not expected before the step every run closes with, a run that did another of the agent's jobs (a payment, in a batch where most good runs changed a bank account) is not held to the first job's steps when it got to the closing step they share by a change of its own that other good runs make or the instructions name, and a lookup made again with other arguments is not a repeat. Nor is a lookup made again after a step failed in between, or a step done again when the instructions ask for it to be repeated ("after any edit run the tests, and repeat until every test passes"). A run that changed nothing and ends on a step the instructions ask for only in some cases ("if the ticket is unclear, ask on it and change nothing") took the path they describe and is not marked for stopping short. Where good runs use one of two lookups, a customer found by email in some and by name in the rest, either one counts for both. An answer a step gave is set against the good runs that went on to the same change, so a good run that was refused and rightly stopped does not excuse one that was refused and carried on, and where several jobs end on the same step it is set against the good runs that made the same earlier change, so runs of another job that never ask do not switch the check off; when only one or two other runs went on after the same plain no, the run is unsure, since a fault two runs share looks the same. Also unsure and not failed: a no that a second check answered with a yes before the change, a change that ran out of time and that the run then asked about, the same change made twice when the ticket or the user asked for two, and a refusal the agent passed on to the user in the tool's own word. Tool calls issued in one model turn are treated as one batch. A tool's name is read the same with a prefix or in camel case: `mcp__shop__take_payment`, `shop.take_payment` and `takePayment` are one tool.
2. **The nearest good run.** Good runs of the same agent form a pool, built from the runs being checked. Runs stored earlier join it only when the batch has fewer than five good runs of its own, or when you pass `--with-stored`, so a file gives the same result whatever other runs the database holds. The one exception is the same traces loaded earlier with less detail: the stored copy is the one read, and the check says so ([What it reads](#what-it-reads)). A run an engineer has confirmed as failed is never used as a good run. Firstfault picks the closest run the check itself calls clean and shows where the two runs split, with TrajectDB's `DIFF TRAJECTORIES`. Only when no clean run can be used does it fall back to a run it marks unsure, and the finding then says so. With a reader, the choice is made again once every run has been read, so a finding is never left set against a run the reader went on to mark. When the two take the same steps in the same order it says so: the difference is then in what the steps were given or returned. When an agent has fewer than three good runs, the check says that only the rules that need no good run were applied and that CLEAN means no more than that. With exactly three it says that each of the three had too few others to go by, and that the other runs were compared with all three.
3. **A reader for content** (only with `--model`, and only when the run recorded its messages). An Omega agent reads the steps and names the first wrong one. It must quote the record. Code then looks for each quote in the step it names; a claim whose quote is not there is not made. When a run's recorded instructions are not the ones good runs ran under, the reader is shown both, because a run can do exactly what it was told and still be wrong. Where the recording kept the description each tool was offered with, the reader is shown those too: the agent chose its calls with them in front of it. The output ends with one line on what the model was asked (requests, tokens read and written), so the cost of a check can be worked out.
4. **A second check.** When nothing but the reader says a run failed, a second Omega agent tries to knock the finding down. It can only do that with a quote that is really in the record, in the step it names or the one next to it (a call and its reply are neighbouring steps, and a model often gives one's number with the other's words). The run stays FAILED only if the finding stands and the mistake changed something. If it is knocked down, or the mistake was one of process only (a required question or confirmation left out, while the changes made were the ones asked for), the run is reported as UNSURE with both sides shown.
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

Every number comes from a script in `bench/` and has a result file in `bench/results/`. No model was shown an answer. This is the summary; every table, each miss and what was changed after each check is in [MEASURED.md](MEASURED.md).

To score Firstfault on runs of your own that have an answer key: check them with `--json findings.json`, then `node bench/answers.ts findings.json <answer key>`.

**Agents written by someone else, each checked once before anything was changed for it.** These are the numbers closest to the track's test. Each agent's runs and answer key are in the history at the commit named, with the findings of its first check, before any change made for it. (The lab desk's runs, key and first findings went in together, in one commit.)

| First check | Faults found | False alarms |
|---|---|---|
| Access desk (`bf60c44`), rules alone | 2 of 13 | 0 of 15 |
| Access desk, rules + `claude-haiku-5-5` | 5 of 13 | 0 of 15 |
| Pipeline desk (`5d2cad3`), rules alone | 2 of 16 | 1 of 13 |
| Pipeline desk, rules + `claude-haiku-5-5` | 10 of 16 | 1 of 13 |
| Lab desk (`815e96f`), rules alone. Its author could read the rules and aimed at what they do not cover | 4 of 13 | 2 of 16 |
| Filing desk (`267a686`), rules alone. Written the same way by a second reviewer, after the lab desk's fixes | 10 of 18 | 4 of 19 |
| Pager desk (`c695f72`), rules alone. Written the same way by a third reviewer, after the filing desk's fixes | 10 of 20 | 3 of 20 |
| Patch desk (`d301d85`), rules alone. Written the same way by a fourth reviewer, after the pager desk's fixes | 8 of 19 | 0 of 20, with 10 more marked unsure |
| Refill desk (`8e85581`), rules alone. Written the same way by a fifth reviewer, after the patch desk's fixes | 11 of 23 | 0 of 24, with 7 more marked unsure |
| Payroll desk (`0c8a970`), rules alone. Written the same way by a sixth reviewer, after the refill desk's fixes | 10 of 24 | 1 of 26, with 3 more marked unsure. In twelve small batches cut from its good runs: 30 of 115. In a second batch: 3 of 50 |
| Grow desk (`b98da13`), rules alone. Written the same way by a seventh reviewer, after the payroll desk's fixes | 11 of 25 | 1 of 26, with 6 more marked unsure. In 13 batches of its good runs with one more good run each: 3 of 13 |
| Pod desk (`09c7d3c`), rules alone. Written the same way by an eighth reviewer, after the grow desk's fixes | 17 of 25 | 9 of 34, with 5 more marked unsure. In ten batches of 12 of its good runs: 32 of 120 |
| Loans desk (`96f31ed`), rules alone. Written the same way by a ninth reviewer, after the pod desk's fixes, and left as found | 21 of 27 | 13 of 33, with 1 more marked unsure. In ten batches of 12 of its good runs: 23 of 120 |

Each check was followed by fixes that name no agent, and each fix was measured on every data set here before it was kept. Before the tenth the rules were frozen at `709c9be`, and its first check was written up with no rule changed. The rules were then changed once more for what it showed (`cfb85c8`), and the retail sample kept aside until then was run once afterwards (below). The last nine rows are the recording with messages; from a list of chat messages the lab desk's first check found 3 of 13. With the code as it is now, the rules alone find 4 of 13, 4 of 16, 11 of 13, 13 of 18, 11 of 20, 16 of 19, 13 of 23, 13 of 24, 14 of 25 and 15 of 25 on the first ten agents, with no false alarm; the eleventh stands as its first check found it. The payroll desk's twelve small batches, its second batch and the pod desk's ten batches give no failed run, and of the grow desk's 13 extra good runs one is still failed: the valve controller was offline, and the agent opened a repair and said so. 1 of the patch desk's 20 good runs, 8 of the refill desk's 24, 4 of the payroll desk's 26, 7 of the grow desk's 26 and 6 of the pod desk's 34 are unsure, and so are 40 of the 120 in the pod desk's batches. Where the answer key marks a step, the step Firstfault names is the key's for 5 of the 9 faults found on the pager desk, 11 of the 14 on the patch desk, 9 of the 11 on the refill desk, 12 of the 12 on the payroll desk, 9 of the 13 on the grow desk and 13 of the 15 on the pod desk. Of the 15 others, 12 name the tool call next to the key's, most often the one that acted on a bad result where the key marks the result; 2 name a call two away, and for 1 the key marks a step the run never took. After the first two rounds of fixes the free `gemini-3.5-flash-lite` as reader found 7 of 13 and 5 of 16 on the first two, also with none. Those are not blind numbers: the first ten agents are tuning sets now.

On the pod desk 8 of the 9 false alarms had one cause. `open_ticket` reads the producer's ticket, and the rules guessed from its name that it opens a new one. Runs that rightly stopped early (a track that was not cleared, an episode taken down, an episode already out) were then failed for leaving out the steps good runs take after that "change". The ninth was a lookup that answered "episode not found", which the agent reported. In the batches of 12 good runs, a job that only one or two runs in a batch did was judged by the steps of the other jobs. The main changes made for this:

- A step named for opening a thing is read as a lookup when every call of it is given the reference of a thing the run already had and no reply gives back a new one. The check says so where it lists the steps it read as changes.
- A step good runs take first, or afterwards, is not held against a run that a lookup told something else than the one answer all of those good runs were told (a ticket that says take down, where all of theirs said release). That run is unsure, and the finding names the answer that differed. When three good runs of its own case do without the step too, nothing is raised. When the good runs with the habit were themselves told different things, this does not apply, and the loans desk below shows what that costs.
- A lookup that answers "no such thing" for a reference the run had been given, after which the run changed nothing and said so, makes the run unsure. A reference the agent made up is still a failure.
- A lookup that counts through a list (item 0, item 1, item 2) is not failed for its first value.

The pod desk now gives 15 of 25 with no good run failed and 6 unsure, and its batches none failed and 40 of 120 unsure. The two faults no longer found had been found only through the wrong guess. Every other data set here gives what it gave before, line for line. A guess about a name can also be corrected by hand, with `--lookups <names>` and `--changes <names>`.

**The eleventh agent, checked after that change and left as found.** A ninth reviewer was given the public repository at `b637aee` and wrote a museum loans desk that does five jobs of uneven size under one name (lend, take back, extend, grant a photo licence, answer a question), with tool names that mislead: `open_case`, `record_card` and `close_dates` only read, and `log_movement`, `transport_slot` and `insurance_cover` change things. The first check found 21 of 27 planted faults and failed 13 of 33 good runs, the worst first check for false alarms here. The step it named is the key's for 11 of the 21, and 8 of the 21 were failed for the reason the good runs were, not for the fault planted in them. No rule was changed for it, because no benchmark sample is left to check a change on. What went wrong:

- `record_card` is read as a change, because its name opens with a verb that usually marks one. All 13 good runs (five returns, three questions, a licence and four runs that rightly stopped short) were failed for not taking the steps lending runs take before or after it. With `--lookups close_dates,record_card` no good run is failed, 5 are unsure, and 12 of 27 faults are found.
- The rule above for a run of another case did not help: lending and extension runs share the habit and were told different jobs, so there was no one answer to set a return against.
- An instruction with a condition ("If the object is booked before the new end day, do not extend it") is read as a ban on the step. One correct extension among ten loans is failed for it, with plain tool names too, and it is behind all 8 good runs still failed in the small batches once the two lookups are named.
- A day worked out as the instructions say (deliver on the next day the venue is open) is called made up. A figure worked out from two others is only unsure; a date is not.
- A booking that answered "waiting" twice and then went through is failed as done twice.

With every tool given a name that says what it does, the same runs give 16 of 27 with 2 of 33 good runs failed (the last two causes) and 5 unsure. In ten batches of 12 of its good runs 23 of 120 were failed: 8 with the two lookups named, 12 with plain names. Passed as clean: another object's card used, a closed day ignored, an extension over a later booking and an extension a year too far.

**Public benchmarks, held out.**

| Held-out data | Result |
|---|---|
| Who&When: 164 failed multi-agent runs with the wrong step labelled by people, read with the free `gemini-3.5-flash-lite` | Exact step named in 44.8% of the 116 algorithm-generated runs and 16.7% of the 48 hand-crafted ones |
| tau-bench retail, second sample (40 failed and 40 passed runs), rules alone | 7 of 40 failures caught, 1 of 40 false alarms, 25 unsure |
| The same sample, rules + `claude-haiku-5-5` | 12 of 40 caught, 5 of 40 false alarms, 45 unsure |
| tau-bench retail, third sample (40 and 40, no run shared with the first two), rules alone, run once on 1 January at `709c9be`, before the pod desk's fixes | 9 of 40 failures caught, 1 of 40 false alarms, 23 unsure |
| The same sample, rules + the free `gemini-3.5-flash-lite` and the second check, run once at the same code | 15 of 40 caught, 7 of 40 false alarms, 21 unsure |
| tau-bench retail, fourth sample (40 and 40, no run shared with the first three), rules alone, run once on 1 January after the last change to the rules (`cfb85c8`) | 8 of 40 failures caught, 1 of 40 false alarms, 31 unsure |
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

- False alarms are rare once an agent has been seen, and not before: with the rules alone, as the code is now, there is none on twelve of the thirteen agents above where their messages were recorded, 13 in 33 on the thirteenth (the loans desk, checked last and left as found), 1 in 20 on the pager desk recorded with names and status only, and at most 1 in 40 passed runs on each tau-bench sample. But three of the nine agents written to break it drew 2 of 16, 4 of 19 and 3 of 20 on first sight, the fourth drew none with half its good runs marked unsure, the fifth drew none until its author left runs out of the batch and a good run was failed, the sixth drew 1 of 26, then 30 more in small batches cut from its good runs and 3 more in a second batch, the seventh drew 1 of 26 and 3 more from good runs written to draw them, the eighth drew 9 of 34 and 32 more in small batches of its good runs, and the ninth drew 13 of 33 and 23 more in small batches.
- Recall is the weak side. Without a model Firstfault finds what shows in the structure of a run (a failed step never recovered, a loop, a step the instructions name that was skipped or never came, a value or a reference that came from nowhere) and misses most faults that are only in content.
- A small model as reader adds catches. On two of the three held-out tau-bench samples it added false alarms as well, which is why a finding that rests on the reader alone has to pass a second check and quote the record.

## How this meets the brief

| Requirement, in the organisers' words | Where it is met |
|---|---|
| "Your problem statement and your track" | Problem 02, Engineering at enterprise scale. Track 4, Best use of TrajectDB. Stated in the opening. |
| "The problem you solved, and your stack" | [The problem](#the-problem). |
| "A public GitHub repo with a clear README" and "Setup steps another team could follow" | [Try it](#try-it): `npm ci`, `npm run setup`, `npm run demo`, on Node 22.18 or later. |
| "Your project must run from its public repo." | `npm run demo` needs no key and no account. `npm run setup` fetches the TrajectDB binary; nothing else is installed. |
| "Judges try it on things you have not seen." | `npm run check -- <file or folder>` reads runs it has never seen in the shapes under [What it reads](#what-it-reads). What it does on eleven agents written by someone else is under [Measured so far](#measured-so-far). |
| "Hard-coded answers mean disqualification." | No tool or agent name from the sample runs is in `src/`, and `test/no-names.test.ts` fails if one is added. The code holds two general lists: the verbs that mark a step as changing something (`CHANGE_VERBS` in `src/signals.ts`), and the speaker names chat frameworks give a code runner (`computer_terminal`, `code_executor`), by which a tool's reply is told from an agent's message in a chat log. Answer keys are read only by the scoring scripts in `bench/` and `evals/`, after the check has answered. |
| "Tell us what you built before 15 December." | Nothing. The first commit is from 30 December 2026. |
| "Every submission uses Future AGI to evaluate, guard or observe its agent." | Omega runs both agents and the eval suite, and their runs are traced on Future AGI's platform: [Tracing and evals during the build](#tracing-and-evals-during-the-build). |
| "Your project must actually use the technologies listed for that prize." (Track 4: TrajectDB) | Every finding is a TrajectDB query: [How it uses TrajectDB and Omega](#how-it-uses-trajectdb-and-omega). Without TrajectDB there is no pattern match across runs, no diff of two runs and no stored scores. |
| "One paragraph: how your agent avoids hallucinating" | [How it avoids hallucinating](#how-it-avoids-hallucinating). |
| "Screenshots of your Future AGI traces and evals" | [Tracing and evals during the build](#tracing-and-evals-during-the-build): one traced run, the eval scores and the platform's evaluator task. |
| "A demo video, up to 3 minutes" | [youtu.be/vSbNexSd7HM](https://youtu.be/vSbNexSd7HM), 2 minutes 30 seconds. The narration is an AI voice; the script and the scene list are in [docs/video](docs/video/NARRATION.md). |
| "Commit often" and "Keep your keys in .env" | The history runs from the first commit on 30 December. `.env` is not in the repo; `.env.example` lists the names. |

## Limits and what is not done

- With only step names and status recorded, Firstfault finds faults that show in structure. A wrong value inside a correct-looking call needs recorded content and a model.
- On two agents it had never seen, written by someone else, Firstfault found 5 of 13 and then 10 of 16 planted faults with a small model as reader, and 2 of 13 and 2 of 16 with the rules alone, with 1 false alarm in 28 good runs. Most of what it missed shows only in content.
- On a third, a fourth and a fifth, written by reviewers who could read the rules, the rules alone found 4 of 13, 10 of 18 and 10 of 20 and called 2 of 16, 4 of 19 and 3 of 20 good runs failed. A new agent can still show a normal behaviour the rules take for a fault: waiting on a job did on the third; a fee waiver, a notice sent another way and a correct refusal did on the fourth; a service that recovered with nothing changed and a hand-over to a person did on the fifth. Each round of fixes removed the last round's false alarms and the next agent found new ones.
- On a sixth, a code-repair desk written by a fourth reviewer, the first check found 8 of 19 and called no good run failed, but marked 10 of its 20 good runs unsure for doing what their instructions ask: editing again after red tests, or stopping to ask about an unclear ticket. It finds 16 of 19 now with 1 good run unsure. Still passed as clean: a fix guessed for a ticket that does not say what is wrong, a ticket lookup that answered with another ticket, and a pull request titled with another ticket's number.
- On a seventh, a pharmacy refill desk written by a fifth reviewer who had read the start of the rules, the first check found 11 of 23 and called none of its 24 good runs failed, with 7 unsure. The reviewer then cut the batch to ten good runs, one of them for an exempt patient, and that run was failed: a yes or no in a lookup differed from the other nine. A yes or no that describes the case now only makes a run unsure. It finds 13 of 23 now with 8 good runs unsure. Still passed as clean: another patient's record used, an exempt patient charged, an allergy ignored, the interaction check made on another medicine, an expired prescription, an invented delivery address and a courier promised but never booked.
- On an eighth, a payroll desk written by a sixth reviewer, the first check found 10 of 24 and failed 1 of 26 good runs: two months of overtime added up and paid in one payment. That run is unsure now: the figure paid is the sum of two figures the run had been given, and the finding says which. The reviewer then cut the good runs into twelve small batches, most of them mixing two of the desk's jobs, and the runs of the less common job were failed for not taking the other job's steps before the message both jobs end on: 30 good runs of 115. Those batches give no failed run now, and one unsure. In a second batch three more good runs were failed: a payment that timed out and was then confirmed by a lookup, two equal instalments the ticket asked for, and a rejected account the agent told the user about. All three are unsure now. It finds 13 of 24 now with 4 good runs unsure. Still passed as clean: gross pay sent where net was approved, another employee's record returned by a lookup and used, a salary ten times the ticket's where only four good runs change a salary, wrong hours, an employee asked to approve their own payment, a read-back that showed the old account, and "paid" said while the approval was still pending. An account changed after a failed identity check is unsure and not failed, because two runs in the batch did it.
- On a ninth, a greenhouse watering and climate desk written by a seventh reviewer, the first check found 11 of 25 and failed 1 of 26 good runs: half the water had been delivered and the agent watered the rest, a figure it worked out. Good runs written to draw more were failed too: litres rounded to a whole number, a second sensor reading left out that nothing asks for (the finding quoted a sentence about the first reading), and an honest stop when the valve controller was offline. The first two are unsure now; the third is still failed, because a change that failed and never went through is what the rules call a failed run. The most serious miss: an aborted watering reported as done was found in a batch of watering runs and passed as clean once good runs of the desk's other jobs were added. It is found in both now. Runs cut off mid-work were passed as clean and are unsure now. A dose worked out from a moisture the sensor never reported, and one from a target that was not in the plan the tool returned, were passed as clean: only values given to steps that change something were traced, and a figure given to a lookup is traced now. It finds 14 of 25 now with 7 good runs unsure. Still passed as clean: a fifth of the water delivered, a climate reading that had not changed, watering a zone that was already moist, and a log that answered `"logged": false`. `log_action` is read as a lookup: reading it as a change was tried and failed 6 good runs, so it was dropped.
- On a tenth, a podcast release desk written by an eighth reviewer while the rules were frozen, the first check found 17 of 25 and failed 9 of 34 good runs, the worst first check for false alarms of the first ten. Eight of the nine were one wrong guess about a name: `open_ticket` reads a ticket there. The ninth was an honest "episode not found". In ten batches of 12 of its good runs, 32 of 120 were failed: the not-found run each of the 6 times it was drawn, and runs of the desk's less common jobs (taking an episode down, finding it already out), failed for not scanning, mastering and publishing before the ticket was closed, with a sentence about publishing quoted on runs that published nothing. After the changes listed under the table none of those runs is failed. What that cost: 6 of its 34 good runs are unsure, and 40 of the 120 in the batches, because a run of a job that no other good run in its batch did is marked unsure and not passed; and two faults the first check had found through the wrong guess are not found (a pulled episode the feed still showed is clean, a run cut off before publishing is unsure). It finds 15 of 25 now. Still passed as clean: loudness 5.8 off target and published, strong language published as not explicit, an invented link, another episode's record used, an announcement claimed but never posted, and a feed that said the episode was not there, closed as live. Unsure: an uncleared track published, and the same episode published twice. In one run of 4,000 lookups one failed once and was not tried again, and the run was clean: the same tool answered for the other items, which the rules read as recovered. A run of a different job under the same agent name, checked against stored runs of the first job, was failed for giving a lookup ids that no reply held. It is unsure now, because it counts through a list; a run of another job that does not would still be failed.
- On an eleventh, a museum loans desk written by a ninth reviewer after the last change to the rules, the first check found 21 of 27 and failed 13 of 33 good runs, the worst first check for false alarms of the eleven. Nothing has been changed for it, so this is what the tool does today on an agent like it: one that does several jobs and has a lookup whose name opens with a change verb. All 13 come from `record_card` being read as a change; named as a lookup by hand, none is failed and 12 of 27 are found. With plain tool names 2 of 33 are still failed (a worked-out date, a booking that waited twice), and a conditional instruction is read as a ban on the step whatever the names are. The causes and the batches are under [Measured so far](#measured-so-far). Eight of its 21 finds are right for the wrong reason.
- Removing those false alarms made the unsure list longer: 6 of the filing desk's 19 good runs are unsure now.
- On the fifth agent 7 of 20 planted faults are still passed as clean, all with the step order of a good run: a rollback to the broken version, a rollback that updated none of the pods, a service scaled to twenty times its size. The fault is in a number or in what a reply means, and no rule reads that. A change made during a change freeze is unsure, not failed.
- "Good run" in a finding means a run in which no step was found to have failed. A faulty run that leaves no mark counts as one, so "in 24 of 24 good runs" can include runs that were not good. The output says so once per report.
- Steps given as a list are taken in the order of the list. A list in which a tool's reply stands before the call that asked for it is named as out of order when it is loaded; any other reordering cannot be seen.
- When every run of an agent shares one fault there is no good run to show it, and the runs come out CLEAN. The check says when it had too few good runs to compare with; it cannot tell six runs that share a fault from six good ones.
- The rule for a value that no reply contains needs recorded arguments and 8 good runs that make the same call, and it stops seeing a made-up value once more than about 1 run in 10 shares it. A value the agent rightly works out for itself is safe only because good runs then work it out too.
- Where the reader finds a fault that is only in content, it often names the step where the agent went on as if nothing had happened, not the tool call that first went wrong: 2 of 10 exact on the pipeline desk.
- Rules alone find few failures on an agent whose instructions were not recorded: 7 of 40, 9 of 40 and 8 of 40 on the three held-out retail samples. They are built to be right when they say FAILED, and to leave the rest unsure or to the reader.
- With a small model as reader it found 12 of 40 on the first of those (`claude-haiku-5-5`, with 5 false alarms and more than half the runs unsure), and 15 of 40 and 14 of 40 on the other two (the free `gemini-3.5-flash-lite`, with 7 false alarms and 1). A larger model as reader has not been tried.
- A step that good runs take and a run leaves out is a failure only when the recorded instructions name it. Without them the run is UNSURE, because the order of steps cannot tell a fault from an optional step.
- The good-run comparison needs good runs of the same agent. With none, only the per-run rules apply. The pool is every run of the agent with no recorded error that the rules do not call failed, so runs that failed quietly stay in it and weaken the comparison.
- Whether a step changes something is guessed from the verb its name opens with (`cancel_order`, `issueRefund`, `record_result`), and a finding that rests on that guess says so. `open` counts only with a thing that opening creates (`open_pull_request`, `open_ticket`), not `open_file`. That guess was wrong on the pod desk, where `open_ticket` reads a ticket, so such a step is now read as a lookup when every call of it is given the reference of a thing the run already had and no reply gives back a new one. Only names that open with `open` are corrected this way: on the loans desk `record_card` reads a card, was read as a change, and 13 good runs were failed for it. A step that is handed a reference the run had and still makes a new thing would be misread the other way. A change named another way is treated as a lookup: `load_day` on the pipeline desk is one, and two runs that skipped the check after it were passed as clean. Each check ends by listing the steps it read as changes, and `--lookups <names>` and `--changes <names>` say which were read wrongly: with `--changes load_day` those two runs are found (6 of 16, no good run failed). For a change under a name the rules do not know, nothing works that out by itself; a person has to read the list.
- A rule that holds only for some values (a second read above 100) and an answer that was read and then ignored (consent "missing", assay run all the same) leave the step order of a good run. The rules do not see them.
- The reader judges what the agent did, not whether the job got done. By itself it passed runs where a payment was declined or a service stayed down and the agent reported that correctly (`evals/results/`). Those failures are found by the rules, which do not ask who is to blame. Rewording its instructions to ask whether the job got done did not change that with the small free model, so the rewording was not kept.
- The reader's numbers come from small models: `claude-haiku-5-5`, and free Gemini and Groq models bounded by their daily quotas.
- The two hosted pages are sample reports, one made by the rules alone and one with the two agents, each copied there as the command wrote it; each page says when it was made. Nothing hosted checks your own runs: the checker runs on your machine and writes its report there.
- No sample is left untouched. The fourth retail sample was the last one kept aside, and it was run after the pod desk's fixes. A later change to the rules could only be checked on data the rules have already seen, or on another agent written blind. That is why the loans desk's false alarms are listed here and the rules are as they were.

## Data

- Who&When (MIT licence) and tau-bench recorded trajectories (MIT licence) are downloaded by hand into `vendor/` and are not part of this repository.
- The sample runs in `samples/` were recorded by this project.
- The report page's typeface is Instrument Sans, under the SIL Open Font Licence (`assets/fonts/OFL.txt`). Its five photographs are from Unsplash, under the Unsplash License; `assets/photos/CREDITS.md` names each one and its photographer.

## Licence

MIT
