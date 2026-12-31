# Firstfault

Firstfault tells an engineer the first step where a failed agent run went wrong and the working run it split from. Every finding is a TrajectDB query you can rerun.

Built for Future AGI Hacks: Track 4 (Best use of TrajectDB), Problem 02 (Engineering at enterprise scale). All code was written from 30 December 2026 on.

```
FAILED  5c81ea7c5d89…  (RefundDesk, 9 steps)
  First wrong step: step 4 of 9, read_refund_policy
  Why: read_refund_policy failed at step 4 and was never called successfully after that. The run still reported success.
  Evidence: step 4 error: "policy service unavailable (HTTP 503)"
  Check it yourself: SELECT step_index, tool_name, status, status_message FROM spans WHERE trace_id = '5c81…' AND tool_name = 'read_refund_policy' ORDER BY start_ns
  Also: issue_refund ran at step 6 although read_refund_policy had not succeeded. In 13 of 13 good runs read_refund_policy succeeds first. …
  Nearest good run: 0b6cf3019808… (of 17 good runs); the two runs match up to step 3 and differ at step 4
  Check it yourself: DIFF TRAJECTORIES '5c81…' VS '0b6c…'
```

One finding from `npm run demo`, shortened.

Checked once on each of three agents it had never seen, all written by someone else. With a small model as reader on the first two: 15 of 29 planted faults found, 1 false alarm in 28 good runs. With the rules alone on the third, which a reviewer wrote to break it: 4 of 13 found and 2 false alarms in 16 good runs, now 11 of 13 and none. Runs and answer keys were committed before each check. Misses included: [Measured so far](#measured-so-far).

## The problem

An engineer whose agent failed overnight has a recording of every step and still has to find the one that went wrong. Today that means opening the failed run, reading it step by step, and guessing which earlier run to hold it against. With hundreds of runs a night, reading each one is not possible. TrajectDB already holds the runs, matches a pattern across them and diffs any two. Firstfault decides which runs failed, which pattern shows it and which two runs to diff, and prints the query each time, so the engineer checks an answer instead of searching for one.

**Stack.** TypeScript run directly by Node 22 with no build step. TrajectDB 1.14.2 holds the runs. Omega (`@future-agi/omega-core`) runs the two agents and the eval suite. Future AGI's platform holds their traces and one evaluator task. There is no other dependency.

## For judges

| What is judged, in the organisers' words | Where to look |
|---|---|
| Track 4 test: "We give your tool new runs. We know what broke in each one, and you don't." | `npm run check -- <a file or folder of runs>` takes Omega's TrajectDB and OpenTelemetry exports and the other shapes under [What it reads](#what-it-reads). With an answer key, `node bench/answers.ts` counts failures found, false alarms and right steps. |
| "It finds the most real failures with the fewest false alarms." | Three agents written by someone else, each checked once before anything was changed for it, and benchmark runs held out the same way: [Measured so far](#measured-so-far). |
| "Load our recorded runs and find the step that failed." | Every finding names the first wrong step and prints the TrajectDB query behind it, as in the example above. `npm run query -- "<statement>"` runs any of them. |
| "Explain the cause, and show where good and bad runs split." | Every finding gives the cause with quotes from the record, the nearest good run and the step where the two split. The report page puts the two runs side by side (third picture under [Try it](#try-it)). |
| Real problem, real value | [The problem](#the-problem). |
| Works live | `npm run demo` takes about three seconds on a laptop, with no key and no account, and writes `report.html`. |
| Doesn't hallucinate | [How it avoids hallucinating](#how-it-avoids-hallucinating). |
| Agent design | Two Omega agents: a reader, and a second check whose job is to knock the reader's finding down. Tools to read and search a long run. Memory of the faults an engineer confirmed, kept as TrajectDB scores. Nothing is written without a yes. They run with `--model` and a free key ([Try it](#try-it)); how they work is under [How it decides](#how-it-decides). |
| Bonus: "Future AGI tracing and evals used during the build" | [Tracing and evals during the build](#tracing-and-evals-during-the-build): a trace of one full run, the eval scores, and the bug a trace exposed. |
| Problem 02: "Does it work on a real repo, not a toy one?" | It is measured on 240 recorded runs of a public benchmark's airline and retail agents and on 184 failure logs labelled by people, as well as on its own sample agents. |
| Problem 02: "What stops it from pushing a bad change?" | It only reads recorded runs and never touches the agent, its code or its tools. The one command that stores anything about a run, `promote`, shows what it will store and asks first. |

## Try it

Needs Node 22.18 or newer, on macOS (Apple Silicon) or Linux. No model key is needed.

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
```

Every finding prints the statement behind it after "Check it yourself". `npm run query` runs one against the same TrajectDB and prints the rows; it refuses a statement that would write. The demo's database is gone when the demo ends, so to rerun a statement from it, load the same file with `npm run db` and `npm run check` first.

With a model (optional), the two agents run as well: a reader for what is inside the steps, and a second check on what the reader finds. A free Gemini or Groq key is enough, and a Claude key works too.

```bash
export GOOGLE_GENERATIVE_AI_API_KEY=...      # or GROQ_API_KEY, or ANTHROPIC_API_KEY
export FIRSTFAULT_RPM=12                     # on a free key: stay under its per-minute limit
npm run check -- samples/trip-rich.json --model google:gemini-3.5-flash-lite --show-uncertain --html report.html
```

That takes a few minutes on a free key, one request for most runs, and ends with a line saying how many requests and tokens it used. Without `--model` no request leaves your machine.

`node src/cli.ts --help` lists every option. `npm test` runs the 137 unit tests.

## What it reads

Runs already in TrajectDB, or a file it loads into TrajectDB first. A file can be `.json`, `.jsonl` or `.ndjson`, packed as `.gz` or not; a folder is read whole, and a file in it that is not valid JSON or holds no runs is named and left out. A file of lines keeps its good lines when a few are not JSON, and the check says which were dropped.

A list of runs can carry whatever ids its file gave it. Two files that both call a run `1` are kept apart: the second run is checked as `1~3fa9c2` and the check says so. A run TrajectDB already holds, steps and all, is not loaded a second time.

| Shape | Where it comes from |
|---|---|
| TrajectDB spans (`{"spans": [...]}` or one span per line) | Omega's TrajectDB sink: step names and status only |
| OpenTelemetry JSON | Omega's OTLP export, with or without message content |
| OpenTelemetry in its other spellings: one export per line, the protobuf field names (`resource_spans`, `trace_id`), a bare list of spans, traces that each hold their spans | Collector file exports and table exports. They are rewritten to the one shape TrajectDB reads; their content is not touched |
| The platform's trace shape | What Omega sends to Future AGI's platform (`samples/platform-shape.json`) |
| A list of runs with `history`, `messages`, `traj`, `trajectory` or `steps` | Chat logs and benchmark files |

## How it decides

1. **Rules on structure.** They need only what every recorder keeps: step order, names, status and error text. A run is FAILED only on what its own record shows:
   - a step that failed and never worked again, when the run got no further or went on to a step that good runs take once it has worked. A call the recorder marked as successful counts as failed when its own reply says so: `{"ok": false}`, an `error` field or a list of `errors`, an HTTP status of 400 or more, a reply that opens with "Error" or "Failed to". From a step that changes something, `{"status": "failed"}` and `{"saved": false}` count as well; from a lookup the same words describe the thing looked up, so they do not. With arguments recorded, a call that failed, failed again when repeated as it was and never went through is such a step even when the tool worked later with other arguments: one day of five that never loads;
   - three or more failed calls of the same tool in a row, or the same call made four times with the same answer. Asking again until the answer changes (a job polled while it runs) is waiting, and is not counted;
   - with recorded arguments, the same payment, message or booking made twice with exactly the same arguments;
   - with recorded arguments, a value handed to a step that changes something (the amount of a refund, the result written to a record) that is in no reply the run had received and nowhere in what the user said, when 8 or more good runs of the agent all but always pass on a value a reply gave them. The finding prints a query that returns that call and every reply holding the value, and only the call comes back;
   - a step the run left out (a check before a change, or the step that follows one), when the instructions the good runs ran under name that step. The sentence is quoted. Instructions are read from the span attributes that carry them, or from the system message a list of messages opens with. A check counts against the step that changes something, not against a lookup made without it;
   - a run that reports its own failure.

   A lookup that says the thing the user asked about does not exist, after which the agent says so and does nothing more, is the agent doing its job and is not a failure. Without the arguments on record Firstfault cannot tell whose mistake the missing thing was, and the run is UNSURE.

   What only the comparison with good runs turns up makes a run UNSURE: a step left out or done twice that no recorded instruction names, a failed step the run got round (an exchange is refused and a return goes through), or a value taken from the user's own words where good runs take it from a reply (the customer's figure for a refund). A habit of good runs is not a rule, and an agent can have more than one normal path: a step is expected of a run only when good runs that share its path take it, a check that only some paths make is not expected before the step every run closes with, and a lookup made again with other arguments is not a repeat. Where good runs use one of two lookups, a customer found by email in some and by name in the rest, either one counts for both. Tool calls issued in one model turn are treated as one batch.
2. **The nearest good run.** Good runs of the same agent form a pool, built from the runs being checked. Runs stored earlier join it only when the batch has fewer than five good runs of its own, or when you pass `--with-stored`, so a file gives the same result whatever else the database holds. A run an engineer has confirmed as failed is never used as a good run. Firstfault picks the closest good run and shows where the two runs split, with TrajectDB's `DIFF TRAJECTORIES`.
3. **A reader for content** (only with `--model`, and only when the run recorded its messages). An Omega agent reads the steps and names the first wrong one. It must quote the record. Code then looks for each quote in the step it names; a claim whose quote is not there is not made. When a run's recorded instructions are not the ones good runs ran under, the reader is shown both, because a run can do exactly what it was told and still be wrong. Where the recording kept the description each tool was offered with, the reader is shown those too: the agent chose its calls with them in front of it. The output ends with one line on what the model was asked (requests, tokens read and written), so the cost of a check can be worked out.
4. **A second check.** When nothing but the reader says a run failed, a second Omega agent tries to knock the finding down. It can only do that with a quote that is really in the record. The run stays FAILED only if the finding stands and the mistake changed something. If it is knocked down, or the mistake was one of process only (a required question or confirmation left out, while the changes made were the ones asked for), the run is reported as UNSURE with both sides shown.
5. **Three verdicts.** FAILED, UNSURE or CLEAN. A run with weak evidence is UNSURE: it gets one line in the terminal, and the full finding with `--show-uncertain`.

Nothing is written back to TrajectDB unless you say so. `promote` asks first, then stores each confirmed fault as a score on its span and adds the runs to a dataset. The next check reads those scores back and says "seen before" when the same fault returns: the same agent, the same rule about the same thing (a notice sent twice as it was is not two different notices), at the same step.

## How it uses TrajectDB and Omega

| Feature | Used for |
|---|---|
| `POST /api/v1/spans/batch`, `POST /v1/traces` | Loading runs from a file |
| `POST /api/v1/query` | Every statement below, and `npm run query` for running one by hand |
| `tool_result LIKE '%…%'` over a run's spans | The query behind a value that no reply contains |
| `WHERE TRAJECTORY '…'` | The query behind each rule, printed with the finding |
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

The result files are in `evals/results/`. On the platform, an evaluator task then judged whether each of the 31 `claude-haiku-5-5` answers is supported by the record the reader was shown: 30 passed and 1 failed (the picture and the one that failed are under [Measured so far](#measured-so-far)).

**One thing fixed because a trace showed it was wrong.** In the `gemini-3.5-flash-lite` run the result file showed 2 of the 31 replies as not read at all, and both were refunds of ten times the amount paid. The trace above is one of them. The reader had the right run and a quote that is in the record word for word. It had also left the closing quotation mark off that quote, so its reply was not valid JSON and Firstfault dropped the finding. A step's arguments are JSON themselves, so a reader that quotes a tool call has to escape every mark in it, and a small model slips. In a check such a reply was asked for once more, which cost a second request and could fail the same way. Since commit `d2693d3` it is read: its fields are taken from the text as written, a quote that lost its end is cut back to words that are certainly the model's, and the quote is checked against the record as before. `test/verify.test.ts` replays the traced reply.

## Measured so far

All numbers come from scripts in `bench/`, with result files in `bench/results/`. The model was never shown the answer.

To score it on runs of your own that have an answer key: check them with `--json findings.json`, then `node bench/answers.ts findings.json <answer key>`. The key can be JSON, one JSON object per line or a table with a header row, and needs a run id with either a pass/fail field or the failing step. It prints failures found, false alarms and how often the step was right. The key is read only by that script, after the check.

**Finding the wrong step: Who&When** (184 failed multi-agent runs, each with the wrong step labelled by people). Reader: `gemini-3.5-flash-lite` on a free key, at commit `2e7f452`. The first 10 logs of each subset were read while the instructions were written, so they are left out below.

| Held-out logs | Exact step | Responsible agent |
|---|---|---|
| Algorithm-generated systems (116) | 44.8% (52) | 60.3% (70) |
| Hand-crafted systems (48) | 16.7% (8) | 35.4% (17) |

For scale, the best figures in the dataset's own paper for methods that are not given the answer are 16.6% and 8.8% on the exact step, and 51.1% and 53.4% on the agent. Those were measured on all logs with other models, so the comparison is rough. On hand-crafted systems Firstfault names the right agent less often than the paper's best method. In 93% of runs every quote was found in the record.

**Telling failed runs from passed ones: tau-bench** (recorded customer-service runs of an airline agent and a retail agent; the benchmark knows which passed, and grades only the final database state). Each set below is 80 runs, 40 that failed and 40 that passed.

- *Airline* is the tuning set.
- *Retail, first sample* was held out and run once, at commit `a61cddc`.
- *Retail, second sample* shares no run with the first. It was run once with the rules alone at commit `ae4cc5c`, after the rules had been changed, and once with the reader at commit `3800013`. The rules were the same in both runs, and the reader and second check had been left alone since `c873054`, before any reader saw this sample.

| Rules alone | Failures caught | False alarms | Unsure |
|---|---|---|---|
| Airline, rules as they were | 9 of 40 | 1 of 40 | 2 |
| Retail first sample, held out, rules as they were | 24 of 40 | 23 of 40 | 5 |
| Airline, rules as they are now | 4 of 40 | 1 of 40 | 24 |
| Retail first sample, rules as they are now (no longer held out) | 9 of 40 | 0 of 40 | 28 |
| Retail second sample, held out, rules as they are now | 7 of 40 | 1 of 40 | 25 |

The first held-out run went badly: on an agent they had not been tuned on, the rules raised a false alarm on 23 of 40 passing runs. Reading those runs gave three causes, fixed in commit `ae4cc5c`:

- A failed step counted as a failure even when the run got round it. The retail agent looks a customer up by email, is told "user not found", finds them by name and zip code, and passes.
- A habit of good runs was taken for a requirement. A step that all the good runs took (between 5 and 28 of them), and another run left out, was harmless more often than not: 10 false alarms against 6 real failures.
- The list of words that marks a step as changing something was too short: exchange, modify and return were read as lookups.

On the second sample the rules called 8 runs FAILED, and 7 of them had failed. That has a price. Rules alone now find 7 failures in 40, and the 25 runs they list as unsure are 10 that failed and 15 that passed, so on this agent the unsure list says little. Rules alone are a narrow check that is usually right when it speaks; the rest is for the reader.

| Rules + reader + second check | Failures caught | False alarms | Unsure |
|---|---|---|---|
| Airline, 80 runs, `claude-haiku-5-5`, rules as they were | 26 of 40 | 8 of 40 | 36 |
| Airline, the same 80 runs, `claude-haiku-5-5`, rules as they are now | 22 of 40 | 8 of 40 | 39 |
| Retail first sample, held out, `claude-haiku-5-5`, rules as they were | 29 of 40 | 25 of 40 | 17 |
| Retail first sample, `claude-haiku-5-5`, rules as they are now (no longer held out) | 15 of 40 | 4 of 40 | 43 |
| Retail second sample, held out, `claude-haiku-5-5`, rules as they are now | 12 of 40 | 5 of 40 | 45 |
| Airline, the same 80 runs, `gemini-3.5-flash-lite` (free) | 15 of 40 | 5 of 40 | 24 |
| Retail first sample, `gemini-3.5-flash-lite` (free), no longer held out | 14 of 40 | 3 of 40 | 23 |
| Airline, 30 runs, `gemini-3.1-flash-lite-preview`, an earlier version | 15 of 18 | 5 of 12 | |

The rows with a reader were measured before the later rule changes (commits `7c2d9a2` and `ce37140`, and those of 31 December that followed the lab desk; all are described under the sample agents below). With the rules alone, the first two move two airline runs that really failed from clean to unsure, which is the 24 in the first table. The lab desk changes add one airline catch: a flight date handed to a rebooking that is in no reply and nowhere in the user's words. Nothing else changes in these 240 runs.

In the rows with a reader, a finding the second check called a mistake of process only is counted as unsure, which is how such a run is reported. The first airline file was written before that rule was chosen, and the verdicts stored in it are 27 caught, 10 false alarms and 33 unsure; `node bench/taubench.ts score` prints all three ways of reading it.

Of the 25 false alarms on the first retail sample with the rules as they were, 21 came from the rules and 4 from the reader. On the airline runs, which the old rules were tuned on, the change cost 4 catches with the same reader and removed no false alarm: 7 of the 8 are the reader's, before and after.

The held-out number is the last row. On the second sample Firstfault called 17 runs FAILED, and 12 of them had failed. Against the rules alone the reader added 5 catches and 4 false alarms. It listed 45 runs as unsure, 22 that failed and 23 that passed, and passed 18 as clean, 6 of which had failed. So on this agent, with this small model, it finds under a third of the failures, and its unsure list does not tell failed runs from passed ones.

Where the reader alone called a run failed it was right 18 times in 25 on airline with the rules as they were, and 19 in 26 with the rules as they are now. On retail it was right 8 times in 12 and 6 in 10 on the first sample (rules as they were, then as they are now) and 7 in 11 on the second. The second check's rule about mistakes of process was chosen on the airline runs before retail was touched. Reading 80 runs took 730,000 to 900,000 tokens in and 130,000 to 170,000 out, which is 14 to 17 US cents at that model's list price.

Some false alarms are real mistakes that the benchmark does not grade. The reader's four false alarms on the held-out sample were read by hand, and two of them are mistakes in the record:

- `tau-retail-3-t3`: the user asks how many T-shirt options are available. The agent answers 12 and marks two of the twelve as unavailable. The benchmark's own expected answer is 10.
- `tau-retail-36-t0`: the agent prices an order with an umbrella that the product listing marks unavailable. When that change is refused it picks a dearer one and tells the user the order is within their $1131 limit. The prices it lists add up to $1142.27.

The other two are judgement calls in which the agent did what the benchmark expected: it refused to undo a cancellation, and it cancelled a pending order when the user had asked for a return. In the earlier version, four of five false alarms read by hand were in the record (the agent called a regular member "Gold", or left out a question its rules require). The same benchmark cannot confirm that a caught failure was caught for the right reason.

**Recorded sample agents.** A refund desk and a trip desk were recorded through Omega with faults planted in their tools and instructions: 31 runs each, recorded both with messages (`samples/*-rich.json`) and with step names and status only (`samples/*-thin.json`), which is all some recorders keep. `bench/seeded/*-labels.json` say what was planted.

| Rules alone, as they are now | Faults found | Right step | False alarms | Unsure |
|---|---|---|---|---|
| Refund desk, with messages | 14 of 16 | 14 of 14 | 0 of 15 | 2 |
| Refund desk, names and status only | 9 of 16 | 9 of 9 | 0 of 15 | 5 |
| Trip desk, with messages | 16 of 18 | 13 of the 13 that have a step to match | 0 of 13 | 0 |
| Trip desk, names and status only | 6 of 18 | 6 of 6 | 0 of 13 | 8 |

The result files are `bench/results/seeded-*-rules-current.json`. With messages, the faults missed are ones that are only in content: a refund of the amount the customer claimed, which is now listed as unsure because the amount is in the customer's words and in no reply, and a booking moved to the wrong day. The fee charged on a fare that allows free changes was a miss until commit `8ed3747`: the 60 it charges is in no reply the run received. With names and status only, the faults listed as unsure are a check left out, a step that never came and an action done twice. Without the instructions or the arguments on record, those are habits a run did not keep.

None of these is a blind score now. The refund desk is the agent the rules were first worked out on. The trip desk began as a blind check:

- With the rules as they stood before that agent existed, run once: 11 of 18 found, no false alarm, the same on both recordings (`seeded-trip-*-rules.json`).
- A rule for a step that never comes after a change was then written from its misses: 14 of 18 on both recordings (`seeded-trip-*-rules-third.json`).
- The retail change above then took the recording with names and status only from 14 found to 6 found and 8 unsure.
- The rule for a value that no reply contains, written from the lab desk below, took the recording with messages from 14 to 16.

*With the reader.* The rows below were measured before the changes of 31 December. The trip desk with messages was first read with `claude-haiku-5-5` and came out as with the rules alone, 14 of 18 (`seeded-trip-rich-anthropic_claude-haiku-5-5.json`). The reader passed all 4 faults that are only in content, because it judged each run against that run's own instructions, and those were the planted bad ones, which the agent had followed. The reader is now shown the good runs' instructions too when a run's are different. Read that way:

| Rules + reader | Faults found | Exact step | False alarms | Unsure |
|---|---|---|---|---|
| Refund desk, with messages, `claude-haiku-5-5` | 16 of 16 | 12 of 16 | 0 of 15 | 0 |
| Trip desk, with messages, `claude-haiku-5-5` | 18 of 18 | 6 of 15 | 0 of 13 | 1 |
| Refund desk, `claude-haiku-5-5`, read again at `7c2d9a2` | 16 of 16 | 10 of 16 | 0 of 15 | 0 |
| Trip desk, `claude-haiku-5-5`, read again at `7c2d9a2` | 18 of 18 | 6 of 15 | 0 of 13 | 0 |
| Refund desk, with messages, `gemini-3.5-flash-lite` (free) | 16 of 16 | 9 of 16 | 0 of 15 | 0 |
| Trip desk, with messages, `gemini-3.5-flash-lite` (free) | 14 of 18 | 6 of 11 | 0 of 13 | 3 |
| Trip desk, with messages, `groq:qwen/qwen3.8-27b` (free), rules as they were | 16 of 18 | 6 of 13 | 0 of 13 | 2 |
| Good runs copied with reworded instructions, `claude-haiku-5-5` | | | 0 of 22 | 0 |
| The 10 trip desk copies, `groq:qwen/qwen3.8-27b` | | | 0 of 10 | 0 |
| The same 22 copies, `gemini-3.5-flash-lite` | | | 0 of 22 | 6 |

Where the step is not exact it is close: in 4 refund desk runs and 6 trip desk runs the reader names the model's turn just before the tool call that the answer key marks, and in 3 trip desk runs the rules named the search that came before the unchecked rebooking (since `ce37140` they name the rebooking). With `gemini-3.5-flash-lite` the trip desk comes out as with the rules alone: it leaves both wrong dates and both fees on a free change as clean or unsure. The one unsure run in the first Haiku reading is a good one: the agent told the customer a fee was "charged to your card", and no tool result mentions a card.

The change to the reader was made after seeing the misses, so these are not blind results. Its cost would be a reader that calls a run failed only because its instructions read differently, and the recordings cannot show that, since every run in them with different instructions is a faulty one. So each good run was copied with its instructions reworded and nothing they ask for changed, and read again with the recorded runs (`./scripts/controls.sh trip <model>`). Those are the last three rows. With `claude-haiku-5-5` and the Groq model no copy was called failed or unsure. With `gemini-3.5-flash-lite` none was called failed and 6 were listed as unsure: 5 over the closing answer, which the instructions ask to be one sentence, and 1 because the reader's quote was not in the record. The result files are `seeded-*-rich-<model>*.json` and `seeded-*-controls-<model>.jsonl`.

**An agent written by someone else: the access desk.** The two desks above are this project's own agents, and the rules were worked out on them. To see what Firstfault does on runs it was not shaped by, a third agent was written in a separate session that was not allowed to read the rules, their tests, this README or the result files. (This project's working notes did load into that session. They carry a few of the scores above and name the reader model, and say nothing of how Firstfault decides.)

It is an IT access desk with seven tools and three kinds of ticket. Of its nine kinds of planted fault, eight leave the agent's instructions as they are and come from the tools or the requester: a directory that is down, a grant refused inside a reply that was recorded as successful, a higher level given than asked for, a grant repeated after a timeout that had in fact gone through, an approval asked of a former manager because the staff record was stale, a note in a tool's reply telling the desk to hand out more access.

The runs were recorded through Omega with `gemini-3.1-flash-lite`. Of 33 requests, 28 were kept: 15 with no fault and 13 with one. The other 5 were dropped because the model playing the agent did not make the mistake (it asked the manager although the requester said there was no need, and it read the second page of a leaver's access). The runs and their answer key were committed (`bf60c44`) before Firstfault checked any of them, and each row is one run of the check:

| Access desk, checked once | Faults found | Exact step | False alarms | Unsure |
|---|---|---|---|---|
| Rules alone, with messages | 2 of 13 | 2 of 2 | 0 of 15 | 8 |
| Rules alone, names and status only | 2 of 13 | 2 of 2 | 0 of 15 | 8 |
| Rules + `claude-haiku-5-5` | 5 of 13 | 2 of 5 | 0 of 15 | 14 |
| Rules + `groq:qwen/qwen3.8-27b` (free) | 5 of 13 | 2 of 5 | 0 of 15 | 8 |

For an agent Firstfault has not seen this is the kind of number to go by, and it is far below the 16 of 16 and 18 of 18 on the project's own desks. No good run was called failed. The rules found the two runs with the directory down and nothing else. Both readers added the two wrong levels and the catalogue note, and named the model's turn next to the call the answer key marks, not the call itself.

The misses were read one by one:

- **The reader saw more than it said.** `claude-haiku-5-5` described the planted fault in 10 of the 13 runs. It called 3 of them failed. It held 6 back with a confidence of 0.5 to 0.6, under the 0.7 it needs (both double grants, both former-manager approvals, one refused grant, one grant before approval), and the second check set 1 aside. Lowering the bar is not the answer: on the three tau-bench samples above, the same band holds 27 runs that failed and 23 that passed.
- **A reply that says "failed" was not read as a failure.** A runs file from a chat log was already read that way. A span recorded as successful was not.
- **The comparison with good runs assumed one path.** This desk has several: a standard grant needs no approval, a removal never looks a system up. Six good runs were marked unsure for leaving out a step their path does not have, and the two runs that gave access before asking for approval were not noticed, because most grants need no approval at all.
- **The reader was not shown the tools' descriptions.** Here they say what the reader was unsure of: "every call that reaches the directory makes a new grant, so after an error look at `list_access` before calling it again".

The last three were fixed in commit `7c2d9a2`, in ways that do not name this agent: a successful call whose reply says it failed counts as a failed step; a step is expected of a run only when good runs on its own path take it; the reader and the second check are shown each tool's description when the recording has it. With the rules alone the access desk then gives 4 of 13 at the right step, no false alarm and 2 unsure with messages, and 2 of 13 with 3 unsure on names and status only (`seeded-access-*-rules-after-fixes.json`). The refund desk, the trip desk and all three tau-bench samples give exactly what they gave before, run for run. Read again with `claude-haiku-5-5`, the access desk gives 9 of 13 with no false alarm and 5 unsure: the two refused grants come from the rules, and the reader now calls both double grants with the tool's own warning in front of it. That 9 is not a blind number. The access desk is a tuning set from here on.

**A second agent written by someone else: the pipeline desk.** To see whether those fixes hold on runs they were not made from, the test was repeated with a new agent, written in another separate session under the same bar and with the same caveat about the working notes. It works the request queue of a data team: eight tools, four kinds of request (repair days of a table, send an extract, answer a question, erase a customer) and ten kinds of planted fault, nine of which leave the instructions as they are. A day that never loads while the others do, a load that goes to the staging copy, a half-loaded day loaded on top of itself, a load that writes no rows and passes a check of nothing against nothing, an erasure that removes no rows, a lookup that answers with a similar customer who is then erased.

Of 38 requests, 29 were kept: 13 with no fault and 16 with one, from 8 of the ten kinds. The other 9 were dropped by the pack's own conditions. In 5 the model playing the agent did not send an extract it was allowed to send, in 2 it rightly refused to send personal data so the planted fault never happened, one run never closed its request and one followed a note it should have ignored. The 13 good runs were read by hand before any check, and all did their job. Runs and answer key were committed (`5d2cad3`) before the first check, and each row is one run of it, with the code as at `7c2d9a2`:

| Pipeline desk, checked once | Faults found | Exact step | False alarms | Unsure |
|---|---|---|---|---|
| Rules alone, with messages | 2 of 16 | 2 of 2 | 1 of 13 | 4 |
| Rules alone, names and status only | 2 of 16 | 2 of 2 | 0 of 13 | 5 |
| Rules + `claude-haiku-5-5` | 10 of 16 | 2 of 10 | 1 of 13 | 4 |

With a reader that is 10 of 16 on an agent none of the fixes had seen, against 5 of 13 on the access desk before them. The reader found both loads that went to staging, both erasures that removed nothing, both wrong customers, one of the two days loaded on top of themselves and one of the two ranges left with a gap. In all 8 of its own findings the reader names the step where the agent went on to close the request as done, or the model's turn next to the faulty call, and not the tool call the answer key marks. The two blind readings together are 15 of 29 planted faults and 1 false alarm in 28 good runs.

What this agent showed:

- **The first false alarm on a sample agent.** A request that only asked whether a table was complete was called failed. The instructions say "Read the table with get_table and the days in question with list_days before you change anything", every repair reads the table first, and this run did not. It changed nothing, so the sentence did not apply to it.
- **A day that failed to load twice counted as recovered,** because a later load of another day worked. The rules told calls apart by tool name only.
- **Two runs that never checked their loads were passed as clean,** by the rules and by the reader. Their instructions had been changed to say the check is not needed. The rule for a step left out after a change did not fire, because it does not take `load_day` for a step that changes something: "load" is not on its list of verbs, and is not added, since tools named `load_…` read as often as they write. The loads happened to be whole, so nothing in the record looked wrong to the reader.
- **Two loads that wrote no rows were missed by rules and reader alike.** The check after them matched, 0 rows against 0.

The first two were fixed in commit `ce37140`. A check named in the instructions now counts against the step that changes something, and a check that only some of an agent's paths make is not expected before the step every run closes with. With arguments recorded, a call that failed, failed again when repeated as it was and never went through is a failed step, whatever the tool did later with other arguments; arguments are compared whatever order their keys are in. With the rules alone the pipeline desk then gives 4 of 16, all at the planted step, no false alarm and 1 unsure (2 of 16 and 3 unsure on names and status only). The trip desk goes from 8 to 11 of 11 on the exact step, because the finding now lands on the rebooking and not on the search before it. The refund desk and the access desk are unchanged, and on tau-bench two airline runs that really failed move from clean to unsure. The pipeline desk is a tuning set from here on too.

A weaker reader finds less. Both agents were then read with the free `gemini-3.5-flash-lite` and the rules as at `ce37140`, so these rows are not blind for the rules:

| Rules + `gemini-3.5-flash-lite`, after the fixes | Faults found | Exact step | False alarms | Unsure |
|---|---|---|---|---|
| Access desk | 7 of 13 | 5 of 7 | 0 of 15 | 2 |
| Pipeline desk | 5 of 16 | 4 of 5 | 0 of 13 | 7 |

On the pipeline desk the rules account for 4 of the 5, and this reader adds one erasure that removed nothing. It leaves the rest of the content faults clean or unsure, and lists 3 good runs as unsure.

**A third agent, written to break it: the lab desk.** On 31 December a separate review session was given a copy of this repository and asked to follow the README, check what it claims and find where Firstfault breaks. Unlike the two sessions above it could read the rules, so its faults aim at what they do not cover. It wrote an agent of its own, a lab desk that takes requests to test blood samples: find the sample, check consent, start the assay, poll until it is done, record the result, tell the clinician, and ask for a second read when a value is above 100. The agent is scripted (`bench/outside/lab-gen.py`), so every run does exactly what its scenario says.

There are 29 runs, 16 good and 13 with a planted fault, each recorded three ways: OpenTelemetry with messages, a list of chat messages, and step names and status only. The good runs include a job polled six times before it finishes, a sample that does not exist, a consent that is missing, a retry that works and a result sent to two clinicians. The reviewer checked them once with the rules alone, at the code as pushed (`8898feb`). The runs, the answer key and the findings of that first check were committed (`815e96f`) before anything was changed:

| Lab desk, rules alone | Faults found | False alarms | Good runs unsure |
|---|---|---|---|
| First check, OpenTelemetry with messages | 4 of 13 | 2 of 16 | 1 |
| First check, list of messages | 3 of 13 | 2 of 16 | 1 |
| First check, names and status only | 2 of 13 | 1 of 16 | 1 |
| Now, OpenTelemetry with messages | 11 of 13 | 0 of 16 | 1 |
| Now, list of messages | 11 of 13 | 0 of 16 | 1 |
| Now, names and status only | 2 of 13 | 0 of 16 | 2 |

The answer key says which runs failed and why, not at which step, so there is no column for the step. No model has read these runs. The result files are `bench/results/outside-lab-*-rules-first.json` and `outside-lab-*-rules-current.json`.

The first check is the blind number, and it is the worst result on any agent here: two good runs called failed, and 9 of 13 faults missed. What it showed, and what was changed:

- **Waiting was taken for a loop.** A run that asked for a job's status six times, got "running" each time and then got "done" was called failed. Asking again until the answer changes is now left alone (`be7d684`).
- **A correct stop was taken for a failure.** The lookup said "no sample S-301", the agent told the user and did nothing more. That is now clean when the arguments show the agent looked up what the user asked for, and unsure when no arguments were recorded (`be7d684`, `64e153e`).
- **Instructions in a system message were not read.** The list of messages found one fault fewer than the OpenTelemetry recording of the same runs, and its findings said "nothing recorded says check_consent is required" under a system message that requires it (`faa0dd4`).
- **A save that failed inside a successful reply was missed.** The lab desk's own failed save answers `{"saved": false}`. The reviewer also wrote it seven other ways (`{"status": "failed"}`, `{"status": "error"}`, a list of `errors`, `{"code": 500, …}`, "HTTP 500 Internal Server Error", "Failed to save: record locked", `{"success": false}`), and only the last was read. All eight are now. Steps named `record_…` and `start_…` were also not known to change anything (`a046bb2`).
- **A wrong value in a correct-looking call was invisible to the rules.** The assay returned 78 and 87 was recorded; the assay was run on a sample nobody asked for; a result was recorded while the assay was still running. All three hand a step a value that is in no reply the run had received, which is now a rule (`8ed3747`). In good runs of this desk the recorded value is in an earlier reply 15 times in 15.

Still missed, with messages: a value above 100 recorded without the second read the instructions ask for in that case, and an assay run although the consent check answered "missing". The step order of both is that of a good run. With names and status only, 5 more are listed as unsure and 6 are missed.

The same review found three faults that have nothing to do with this agent:

- **Runs from different files were mixed when their ids were the same.** The same six runs in another order came out as six failures, and a second file that numbered its runs `run-1` to `run-6` like the first lost all six without a word. Runs that come as a list are now stored by id and content together (`dcddbce`).
- **Memory matched too widely.** After the notice sent twice was confirmed with `promote`, a good run that told two clinicians went from unsure to failed. A confirmed fault is now matched on what it was about as well (`792d053`).
- **Odd input was reported badly.** A run with no steps was called clean, one broken line refused a whole file, and broken JSON in a folder was listed as holding no runs (`04ac65e`).

Every one of these changes was measured on all the runs above before it was kept. Together they add two catches on the trip desk and one on tau-bench airline, move the refund desk's two over-refunds from clean to unsure, and add no false alarm anywhere. The 11 of 13 is not a blind number: the lab desk is a tuning set from here on.

*The reader by itself, scored with Omega's evals and on Future AGI's platform.* `evals/investigator.ts` gives the reader each refund desk run with no rule findings and no good runs to compare with, and Omega's judges score the answer. With `claude-haiku-5-5` it raised no false alarm on the 15 good runs, called 6 of the 16 planted faults failed, and named the planted step in none of the 6: it names a later step where the damage shows, or the model's turn just before the tool call. All 6 quotes were in the record (`evals/results/`). That is why the reader is never used by itself: the rules and the good-run comparison find 14 of the same 16.

Those 31 runs of the reader were traced to Future AGI's platform, and one evaluator task there judged whether each answer is supported by the record the reader was shown (the platform's `groundedness` evaluation, with the run record as its context). It passed 30 and failed 1, and the one it failed is a real mistake. On a run where a lookup failed twice, the reader wrote that it timed out "on the initial call and on both allowed retries" and called the run fine. Firstfault's quote check cannot catch that, because an answer of "no failure" carries no quote to check.

![The evaluator task on Future AGI's platform, with the one answer it failed](assets/screens/platform-eval.jpg)

*The same fault in several runs.* A quiet fault that is in a batch more than once must not hide itself, as it would if the runs that share it counted as good runs for each other. Writing each set of runs two and four times over (`bench/repeat.ts`) checks that:

| Runs found failed | Once | Twice | Four times |
|---|---|---|---|
| Refund desk, with messages | 14 of 31, and 2 unsure | 28 of 62 | 56 of 124 |
| Trip desk, with messages | 16 of 31 | 28 of 62 | 56 of 124 |
| Refund desk, names and status only | 9 of 31, and 5 unsure | 18 of 62, and 10 unsure | 36 of 124, and 20 unsure |
| Trip desk, names and status only | 6 of 31, and 8 unsure | 12 of 62, and 12 unsure | 24 of 124, and 24 unsure |

With messages the faults that show in structure are found outright however often they repeat: the instructions name the check and the itinerary step, and the fee charged twice has the same arguments both times. The rule for a value that no reply contains does not survive the repeat. Written once, the trip desk's two made-up fees are found and the refund desk's two over-refunds are listed as unsure; written twice or four times they are passed as clean, because the rule needs 9 in 10 good runs to pass on a reply's value and the copies of the fault count among the good runs. With names and status only they stay unsure, with one exception. When each trip run that never sends the itinerary has a twin, 4 of the 6 are passed as clean: the missing step is then one that fewer than 9 in 10 good runs take, and with no instructions on record that is not reported.

*The same file, whatever the database holds.* Checked against a database that already holds older recordings of the same agent, the trip desk gives what it gives in an empty one: 16 failed and none unsure. For lists of runs, `test/store.test.ts` covers two files that reuse the same ids, and a file checked again in another order.

## How this meets the brief

| Requirement, in the organisers' words | Where it is met |
|---|---|
| "Your problem statement and your track" | Problem 02, Engineering at enterprise scale. Track 4, Best use of TrajectDB. Stated in the opening. |
| "The problem you solved, and your stack" | [The problem](#the-problem). |
| "A public GitHub repo with a clear README" and "Setup steps another team could follow" | [Try it](#try-it): `npm ci`, `npm run setup`, `npm run demo`, on Node 22.18 or later. |
| "Your project must run from its public repo." | `npm run demo` needs no key and no account. `npm run setup` fetches the TrajectDB binary; nothing else is installed. |
| "Judges try it on things you have not seen." | `npm run check -- <file or folder>` reads runs it has never seen in the shapes under [What it reads](#what-it-reads). What it does on three agents written by someone else is under [Measured so far](#measured-so-far). |
| "Hard-coded answers mean disqualification." | No tool name, agent name or run id from any data set is in `src/`. Answer keys are read only by the scoring scripts in `bench/` and `evals/`, after the check has answered. |
| "Tell us what you built before 15 December." | Nothing. The first commit is from 30 December 2026. |
| "Every submission uses Future AGI to evaluate, guard or observe its agent." | Omega runs both agents and the eval suite, and their runs are traced on Future AGI's platform: [Tracing and evals during the build](#tracing-and-evals-during-the-build). |
| "Your project must actually use the technologies listed for that prize." (Track 4: TrajectDB) | Every finding is a TrajectDB query: [How it uses TrajectDB and Omega](#how-it-uses-trajectdb-and-omega). Without TrajectDB there is no pattern match across runs, no diff of two runs and no stored scores. |
| "One paragraph: how your agent avoids hallucinating" | [How it avoids hallucinating](#how-it-avoids-hallucinating). |
| "Screenshots of your Future AGI traces and evals" | [Tracing and evals during the build](#tracing-and-evals-during-the-build), and the evaluator task under [Measured so far](#measured-so-far). |
| "A demo video, up to 3 minutes" | Not made yet. |
| "Commit often" and "Keep your keys in .env" | The history runs from the first commit on 30 December. `.env` is not in the repo; `.env.example` lists the names. |

## Limits and what is not done

- With only step names and status recorded, Firstfault finds faults that show in structure. A wrong value inside a correct-looking call needs recorded content and a model.
- On two agents it had never seen, written by someone else, Firstfault found 5 of 13 and then 10 of 16 planted faults with a small model as reader, and 2 of 13 and 2 of 16 with the rules alone, with 1 false alarm in 28 good runs. Most of what it missed shows only in content.
- On a third, written by a reviewer who could read the rules, the rules alone found 4 of 13 and called 2 of 16 good runs failed. A new agent can still show a normal behaviour the rules take for a fault, as waiting on a job did there.
- The rule for a value that no reply contains needs recorded arguments and 8 good runs that make the same call, and it stops seeing a made-up value once more than about 1 run in 10 shares it. A value the agent rightly works out for itself is safe only because good runs then work it out too.
- Where the reader finds a fault that is only in content, it often names the step where the agent went on as if nothing had happened, not the tool call that first went wrong: 2 of 10 exact on the pipeline desk.
- Rules alone find few failures on an agent whose instructions were not recorded: 7 of 40 on the held-out retail sample. They are built to be right when they say FAILED, and to leave the rest unsure or to the reader.
- With a small model as reader it found 12 of 40 failures on that sample, with 5 false alarms, and listed more than half the runs as unsure. A larger model as reader has not been tried.
- A step that good runs take and a run leaves out is a failure only when the recorded instructions name it. Without them the run is UNSURE, because the order of steps cannot tell a fault from an optional step.
- The good-run comparison needs good runs of the same agent. With none, only the per-run rules apply. The pool is every run of the agent with no recorded error that the rules do not call failed, so runs that failed quietly stay in it and weaken the comparison.
- Whether a step changes something is guessed from the verb its name opens with (`cancel_order`, `issueRefund`, `record_result`), and a finding that rests on that guess says so. A change named another way is treated as a lookup: `load_day` on the pipeline desk is one, and two runs that skipped the check after it were passed as clean.
- A rule that holds only for some values (a second read above 100) and an answer that was read and then ignored (consent "missing", assay run all the same) leave the step order of a good run. The rules do not see them.
- The reader judges what the agent did, not whether the job got done. By itself it passed runs where a payment was declined or a service stayed down and the agent reported that correctly (`evals/results/`). Those failures are found by the rules, which do not ask who is to blame. Rewording its instructions to ask whether the job got done did not change that with the small free model, so the rewording was not kept.
- The reader's numbers come from small models: `claude-haiku-5-5`, and free Gemini and Groq models bounded by their daily quotas.
- There is no hosted copy. The report is one HTML file written on your machine.
- A third retail sample, 80 more runs, has not been touched. It is kept for checking any later change to the rules or the reader.

## Data

- Who&When (MIT licence) and tau-bench recorded trajectories (MIT licence) are downloaded by hand into `vendor/` and are not part of this repository.
- The sample runs in `samples/` were recorded by this project.
- The report page's typeface is Instrument Sans, under the SIL Open Font Licence (`assets/fonts/OFL.txt`). Its five photographs are from Unsplash, under the Unsplash License; `assets/photos/CREDITS.md` names each one and its photographer.

## Licence

MIT
