# Firstfault

Firstfault tells an engineer the first step where a failed agent run went wrong and the working run it split from. Every finding is a TrajectDB query you can rerun.

Built for Future AGI Hacks: Track 4 (Best use of TrajectDB), Problem 02 (Engineering at enterprise scale). All code was written from 30 December 2026 on.

```
FAILED  816f6595c9db…  (refunddesk, 4 steps)
  First wrong step: step 2 of 4, read_refund_policy
  Why: read_refund_policy failed at step 2 and was never called successfully after that. The run still reported success.
  Evidence: step 2 error: "policy service unavailable (HTTP 503)"
  Check it yourself: SELECT step_index, tool_name, status, status_message FROM spans WHERE trace_id = '816f…' AND tool_name = 'read_refund_policy' ORDER BY start_ns
  Also: issue_refund ran at step 3 although read_refund_policy had not succeeded. In 13 of 13 good runs read_refund_policy succeeds first.
  Nearest good run: 5b7fdf84baec… (of 17 good runs); the two runs match up to step 1 and differ at step 2
  Check it yourself: DIFF TRAJECTORIES '816f…' VS '5b7f…'
```

## Try it

Needs Node 22.18 or newer, on macOS (Apple Silicon) or Linux. No model key is needed.

```bash
npm ci
npm run setup     # downloads TrajectDB 1.14.2 into .tools/ and checks its checksum
npm run demo      # checks 31 recorded runs of a refund agent and writes report.html
```

`npm run demo` starts a throwaway TrajectDB, loads `samples/refund-rich.json`, prints the findings and writes `report.html` (one file, open it in a browser). It stops the database when it is done.

The second sample agent, a trip desk, runs the same way: `npm run demo -- samples/trip-rich.json`. Both were recorded with their messages. Each is also there with step names and status only (`samples/refund-thin.json`, `samples/trip-thin.json`), which is all some recorders keep.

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
```

`node src/cli.ts --help` lists every option. `npm test` runs the 94 unit tests.

## What it reads

Runs already in TrajectDB, or a file it loads into TrajectDB first. A file can be `.json`, `.jsonl` or `.ndjson`, packed as `.gz` or not; a folder is read whole, and a file in it that holds no runs is named and left out.

| Shape | Where it comes from |
|---|---|
| TrajectDB spans (`{"spans": [...]}` or one span per line) | Omega's TrajectDB sink: step names and status only |
| OpenTelemetry JSON | Omega's OTLP export, with or without message content |
| OpenTelemetry in its other spellings: one export per line, the protobuf field names (`resource_spans`, `trace_id`), a bare list of spans, traces that each hold their spans | Collector file exports and table exports. They are rewritten to the one shape TrajectDB reads; their content is not touched |
| The platform's trace shape | What Omega sends to Future AGI's platform (`samples/platform-shape.json`) |
| A list of runs with `history`, `messages`, `traj`, `trajectory` or `steps` | Chat logs and benchmark files |

## How it decides

1. **Rules on structure.** They need only what every recorder keeps: step order, names, status and error text. A tool that fails and never recovers, a retry loop that makes no progress, the same action done twice, an action taken before the checks that good runs of the same agent always make first, a change that is never followed by the step good runs take next, a run that stops early. Tool calls issued in one model turn are treated as one batch. "Always" means at least 9 in 10 good runs. When several runs share the same quiet fault that share drops, so the rules also look at what most good runs do (6 in 10): a step that changes something and ran without a check most of them make first. If the instructions those good runs ran under name the check as a step, the run is FAILED and the sentence is quoted. If they do not, or none were recorded, it is UNSURE. A missing later step is treated the same way, except that with nothing but "most good runs" to go on it is not reported at all: a later step that most runs take is as likely optional, like a fee that is not always due. With recorded arguments, the same payment, message or booking made twice with exactly the same arguments is a failure whatever the other runs do.
2. **The nearest good run.** Good runs of the same agent form a pool, built from the runs being checked. Runs stored earlier join it only when the batch has fewer than five good runs of its own, or when you pass `--with-stored`, so a file gives the same result whatever else the database holds. A run an engineer has confirmed as failed is never used as a good run. Firstfault picks the closest good run and shows where the two runs split, with TrajectDB's `DIFF TRAJECTORIES`.
3. **A reader for content** (only with `--model`, and only when the run recorded its messages). An Omega agent reads the steps and names the first wrong one. It must quote the record. Code then looks for each quote in the step it names; a claim whose quote is not there is not made. The output ends with one line on what the model was asked (requests, tokens read and written), so the cost of a check can be worked out.
4. **A second check.** When nothing but the reader says a run failed, a second Omega agent tries to knock the finding down. It can only do that with a quote that is really in the record. If it succeeds the run is reported as UNSURE, with both sides shown.
5. **Three verdicts.** FAILED, UNSURE or CLEAN. A run with weak evidence is UNSURE: it gets one line in the terminal, and the full finding with `--show-uncertain`.

Nothing is written back to TrajectDB unless you say so. `promote` asks first, then stores each confirmed fault as a score on its span and adds the runs to a dataset. The next check reads those scores back and says "seen before" when the same fault returns.

## How it uses TrajectDB and Omega

| Feature | Used for |
|---|---|
| `POST /api/v1/spans/batch`, `POST /v1/traces` | Loading runs from a file |
| `WHERE TRAJECTORY '…'` | The query behind each rule, printed with the finding |
| `DIFF TRAJECTORIES 'a' VS 'b'` | The split against the nearest good run |
| `CLUSTER FAILURES` | Cross-check for runs that fail at the same step for the same reason |
| `POST /api/v1/scores`, scores joined to spans | Memory of faults an engineer confirmed |
| `PROMOTE TO DATASET` | Confirmed failures kept as regression cases |
| Omega `runAgent` | The reader and the second check |
| Omega `evaluate` | An eval suite for the reader (`evals/investigator.ts`), judge results stored as TrajectDB scores |
| Omega's TrajectDB sink and OTLP export | Recording the sample agents (`bench/seeded/`) |
| Omega's tracing to Future AGI's platform | With `FI_API_KEY` and `FI_SECRET_KEY` set, every reader and second-check run is traced on the platform under the project named in `FI_PROJECT_NAME`. Runs of `evals/investigator.ts` arrive there too, each case with an evaluator span that carries the judges' results |

## Measured so far

All numbers come from scripts in `bench/`, with result files in `bench/results/`. The model was never shown the answer.

To score it on runs of your own that have an answer key: check them with `--json findings.json`, then `node bench/answers.ts findings.json <answer key>`. The key can be JSON, one JSON object per line or a table with a header row, and needs a run id with either a pass/fail field or the failing step. It prints failures found, false alarms and how often the step was right. The key is read only by that script, after the check.

**Finding the wrong step: Who&When** (184 failed multi-agent runs, each with the wrong step labelled by people). Reader: `gemini-3.5-flash-lite` on a free key, at commit `2e7f452`. The first 10 logs of each subset were read while the instructions were written, so they are left out below.

| Held-out logs | Exact step | Responsible agent |
|---|---|---|
| Algorithm-generated systems (116) | 44.8% (52) | 60.3% (70) |
| Hand-crafted systems (48) | 16.7% (8) | 35.4% (17) |

For scale, the best figures in the dataset's own paper for methods that are not given the answer are 16.6% and 8.8% on the exact step, and 51.1% and 53.4% on the agent. Those were measured on all logs with other models, so the comparison is rough. On hand-crafted systems Firstfault names the right agent less often than the paper's best method. In 93% of runs every quote was found in the record.

**Telling failed runs from passed ones: tau-bench airline** (recorded customer-service runs, pass or fail known). Airline is the tuning set; retail is held out and has not been run yet.

| | Failures caught | False alarms |
|---|---|---|
| Rules only, 80 runs | 9 of 40 | 1 of 40 |
| Rules + reader + second check, 30 runs, `gemini-3.1-flash-lite-preview` | 15 of 18 | 5 of 12 |

The second row is not good enough yet. Four of the five false alarms were read by hand: in each, what Firstfault reports is in the record (the agent called a regular member "Gold", or skipped a question its rules require), but the final database state was right, and that is all the benchmark grades. The same benchmark cannot confirm that a caught failure was caught for the right reason.

**Recorded sample agents.** Two agents were recorded through Omega with faults planted in their tools and instructions.

*Refund desk* (31 runs, each recorded both ways: `samples/refund-thin.json` and `samples/refund-rich.json`; `bench/seeded/refund-labels.json` says what was planted): 14 of 16 faulty runs found, the right step in all 14, no false alarm in 15 good runs, the same on both recordings (`bench/results/seeded-refund-*-rules.json`). The 2 missed are the runs that refund the amount the customer claimed, a fault that is only in content. The rules were worked out on an earlier recording of this same agent, so this shows coverage and is not a blind score.

*Trip desk, a blind check* (31 runs, each recorded both ways: `samples/trip-thin.json` with names and status only, `samples/trip-rich.json` with messages; `bench/seeded/trip-labels.json` says what was planted). The rules (`src/signals.ts`, `src/reference.ts`) were last changed in commit `bdb1f3d`, before this agent existed, and were run on it once. The result is the same on both recordings:

| Rules only | Faults found | Right step | False alarms |
|---|---|---|---|
| Trip desk, 31 runs | 11 of 18 | 8 of the 11 | 0 of 13 |

What the 7 misses and the 3 other steps were:

- 4 faults are only in content (a booking moved to the wrong date, a fee charged on a fare that allows free changes). Rules cannot see these; they are for the reader, which has not been scored on this agent yet.
- 3 runs stop before sending the customer the new itinerary. The "stopped early" rule needs 90% of good runs to end on the same action. The other faulty runs were still in the pool of good runs, so the figure was 17 of 19 (89.5%) and the rule stayed silent.
- In the 3 runs that skip the fare-rules check, Firstfault names the flight search that ran without the check. The planted label marks the rebooking one step later.

The rules were changed once after this score, in commit `4b04024`: they now also look at what most good runs do, at the agent's recorded instructions, and at the same action done twice with the same arguments (see "How it decides"). The change was worked out on the refund desk and on tau-bench airline, then run on the trip desk once. The score is the same on both recordings: 11 of 18, the right step in 8 of the 11, no false alarm (`bench/results/seeded-trip-*-rules-second.json`). tau-bench airline with rules only is unchanged too, at 9 of 40 and 1 of 40. 
A second change came from the misses listed above, so what follows is not a blind result. Commits `6b4a2f1` and `d8aa498` add a rule for a change that is never followed by the step good runs take next. Its first version also marked 6 good runs unsure, because a fee follows the rebooking in most good runs but not in all; it now says nothing unless nearly all good runs take the step or the instructions name it. With that rule the trip desk reads, on both recordings (`bench/results/seeded-trip-*-rules-third.json`):

| Rules only, with the later rule | Faults found | Right step | False alarms |
|---|---|---|---|
| Trip desk, 31 runs | 14 of 18 | 8 of the 11 that have a step to match | 0 of 13 |

The 3 runs that never send the itinerary are now found, and no run is unsure. The 4 faults left are the ones that are only in content. The refund desk and tau-bench airline come out the same with this rule as without it (14 of 16 and no false alarm; 9 of 40 and 1 of 40), because neither has a run it applies to. So the only evidence for this rule so far is the agent it was written on. The trip desk is still to be scored once with the reader.

*The same fault in several runs.* Before that change, a quiet fault that was in a batch more than once was passed as clean, because the runs that shared it counted as good runs for each other. Writing each set of runs two and four times over (`bench/repeat.ts`) and checking the result shows the difference:

| Runs found failed | Once | Twice | Four times |
|---|---|---|---|
| Trip desk with messages, before | 11 of 31 | 12 of 62 | 24 of 124 |
| Trip desk with messages, now | 14 of 31 | 28 of 62 | 56 of 124 |
| Trip desk, names and status only, now | 14 of 31 | 18 of 62, and 10 unsure | 36 of 124, and 20 unsure |
| Refund desk with messages, now | 14 of 31 | 28 of 62 | 56 of 124 |
| Refund desk, names and status only, now | 14 of 31 | 22 of 62, and 6 unsure | 44 of 124, and 12 unsure |

With messages recorded the shared faults are found outright: the instructions name the skipped check and the itinerary step, and the fee charged twice has the same arguments both times. With names and status only they are UNSURE and listed; before, they were not mentioned.

*The same file, whatever the database holds.* Checked against a database that already held an older recording of the same agent, the trip desk used to give 8 failed and 3 unsure. It now gives what it gives in an empty database: 14 failed and none unsure.

## Limits

- With only step names and status recorded, Firstfault finds faults that show in structure. A wrong value inside a correct-looking call needs recorded content and a model.
- The good-run comparison needs good runs of the same agent. With none, only the per-run rules apply.
- The reader's numbers above come from small free models, bounded by their daily quotas.
- The pool of good runs is every run of the agent that the rules do not already call failed. Runs that failed quietly stay in it and weaken the comparison, as the trip desk shows.
- A quiet fault that several runs share is called a failure only when the recorded instructions name the skipped check. With step names alone such runs are UNSURE, because the order of steps cannot tell a shared fault from an optional step. Loading the refund desk twice over shows it: recorded with names and status only, the three runs that refund without reading the policy are FAILED when loaded once and UNSURE when each has a twin. Recorded with messages they stay FAILED, with the sentence of the instructions quoted.
- Not done yet: the held-out retail run, the trip desk scored with the reader, evals on Future AGI's platform.

## Data

- Who&When (MIT licence) and tau-bench recorded trajectories (MIT licence) are downloaded by hand into `vendor/` and are not part of this repository.
- The sample runs in `samples/` were recorded by this project.
- The report page's typeface is Instrument Sans, under the SIL Open Font Licence (`assets/fonts/OFL.txt`). Its five photographs are from Unsplash, under the Unsplash License; `assets/photos/CREDITS.md` names each one and its photographer.

## Licence

MIT
