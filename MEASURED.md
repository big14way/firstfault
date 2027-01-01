# Firstfault: everything measured

This is the full account behind the summary in the [README](README.md#measured-so-far): every table, each miss, and what was changed after each check. A check made before anything was changed for that data is called blind or held out; every other number says that it is not.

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
- *Retail, third sample* shares no run with the first two. It was run once, with the rules alone, on 1 January at commit `709c9be`, while the rules were frozen, and its result file was committed as it came out (`906054b`). Where it said FAILED it was right 9 times in 10: all nine are a step that failed and never went through (a customer lookup that found nobody, an address change or a return that was refused), and the false alarm is a refused return on a run the benchmark passed. Of the 23 unsure, 18 are passing runs. It was then read once with the free `gemini-3.5-flash-lite` and the second check at the same code (`4826dd9`, 101 requests): 15 of 40 caught and 7 of 40 false alarms. All nine of the rules' catches stood; the reader added 6 catches and 6 false alarms, five of them on runs the rules alone had called clean, and the second check knocked down one finding and let 12 stand. So on this agent the reader's FAILED was right 11 times in 18, and the rules' 9 times in 10.
- *Retail, fourth sample* shares no run with the first three and was the last one kept aside. It was run once, with the rules alone, on 1 January at commit `cfb85c8`, after the changes that followed the pod desk (below), and its result file was committed as it came out (`91499ed`). Where it said FAILED it was right 8 times in 9: all nine are a step that failed and never went through (a customer lookup that found nobody, a return, an exchange or an order change that was refused), and the false alarm is a refused return on a run the benchmark passed. Of the 31 unsure, 16 are passing runs. None of the changes made after the pod desk decided a verdict here. It was then read once with the free `gemini-3.5-flash-lite` and the second check at the same code (`d6ad69d`, 94 requests): 14 of 40 caught and 1 of 40 false alarms. All eight of the rules' catches stood, and their one false alarm with them; the reader added 6 catches and no false alarm, and the second check knocked down 5 findings, all on runs that really failed, and let 6 stand. No sample is left that the rules have not been run on.

| Rules alone | Failures caught | False alarms | Unsure |
|---|---|---|---|
| Airline, rules as they were | 9 of 40 | 1 of 40 | 2 |
| Retail first sample, held out, rules as they were | 24 of 40 | 23 of 40 | 5 |
| Airline, rules as they are now | 4 of 40 | 1 of 40 | 25 |
| Retail first sample, rules as they are now (no longer held out) | 9 of 40 | 0 of 40 | 28 |
| Retail second sample, held out, run once at `ae4cc5c` | 7 of 40 | 1 of 40 | 25 |
| Retail second sample, rules as they are now (no longer held out) | 7 of 40 | 1 of 40 | 26 |
| Retail third sample, held out, run once at `709c9be` | 9 of 40 | 1 of 40 | 23 |
| Retail fourth sample, held out, run once at `cfb85c8` | 8 of 40 | 1 of 40 | 31 |

The rows for the rules as they are now can be printed again from the result files, with no database and no model: `node bench/taubench.ts score --domain airline --tag current`, `--domain retail --tag current`, `--domain retail --tag second-sample-current` and `--domain retail --tag third-sample`.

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
| Airline, the same 80 runs, `gemini-3.5-flash-lite` (free), read again on 1 January at `8f7567d` | 17 of 40 | 2 of 40 | 25 |
| Retail first sample, `gemini-3.5-flash-lite` (free), no longer held out | 14 of 40 | 3 of 40 | 23 |
| Retail third sample, held out, `gemini-3.5-flash-lite` (free), run once on 1 January with the rules as they were at `709c9be` | 15 of 40 | 7 of 40 | 21 |
| Retail fourth sample, held out, `gemini-3.5-flash-lite` (free), run once on 1 January with the rules as they are now (`cfb85c8`) | 14 of 40 | 1 of 40 | 29 |
| Airline, 30 runs, `gemini-3.1-flash-lite-preview`, an earlier version | 15 of 18 | 5 of 12 | |

The rows with a reader were measured before the later rule changes (commits `7c2d9a2` and `ce37140`, and those of 31 December that followed the lab desk and the filing desk; all are described under the sample agents below), except the airline row of 1 January and the rows of the third and fourth retail samples, each read with the rules as they were on the day. The airline row was read to see what the second check's change of that day (`c02d5c3`, a quote accepted from the step next to the one named) does on these runs. It does nothing here: the second check knocked down 10 findings, 3 on passing runs and 7 on runs that really failed, and none of the 10 rests on a quote from a neighbouring step. The difference from the row above it is the rule changes in between and a model that does not say the same thing twice (`taubench-airline-google_gemini-3.5-flash-lite-jan1.jsonl`). With the rules alone, the first two move two airline runs that really failed from clean to unsure; they are two of the 25 unsure in the first table. The lab desk changes add one airline catch: a flight date handed to a rebooking that is in no reply and nowhere in the user's words. Nothing else changes in these 240 runs.

In the rows with a reader, a finding the second check called a mistake of process only is counted as unsure, which is how such a run is reported. The first airline file was written before that rule was chosen, and the verdicts stored in it are 27 caught, 10 false alarms and 33 unsure; `node bench/taubench.ts score --domain airline --model anthropic:claude-haiku-5-5` prints all three ways of reading it.

Of the 25 false alarms on the first retail sample with the rules as they were, 21 came from the rules and 4 from the reader. On the airline runs, which the old rules were tuned on, the change cost 4 catches with the same reader and removed no false alarm: 7 of the 8 are the reader's, before and after.

The held-out number here is the row for the second retail sample with `claude-haiku-5-5`. On that sample Firstfault called 17 runs FAILED, and 12 of them had failed. Against the rules alone the reader added 5 catches and 4 false alarms. It listed 45 runs as unsure, 22 that failed and 23 that passed, and passed 18 as clean, 6 of which had failed. So on this agent, with this small model, it finds under a third of the failures, and its unsure list does not tell failed runs from passed ones.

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
| Trip desk, with messages | 16 of 18 | 13 of the 13 that have a step to match | 0 of 13 | 2 |
| Trip desk, names and status only | 6 of 18 | 6 of 6 | 0 of 13 | 8 |

The result files are `bench/results/seeded-*-rules-current.json`. With messages, the faults missed are ones that are only in content: a refund of the amount the customer claimed, which is now listed as unsure because the amount is in the customer's words and in no reply, and a booking moved to the wrong day, which is listed as unsure since `5fe3242` because the date given to the flight search is in nothing the run had been given. The fee charged on a fare that allows free changes was a miss until commit `8ed3747`: the 60 it charges is in no reply the run received. With names and status only, the faults listed as unsure are a check left out, a step that never came and an action done twice. Without the instructions or the arguments on record, those are habits a run did not keep.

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

*The trip desk read again on 1 January 2027.* For the second hosted report the trip desk with messages was read with the free `gemini-3.5-flash-lite` and the code as it is now, three times in one morning. The rules alone find 16 of its 18 faults with the exact step in all 13 the key marks, and the two they miss are both rebookings onto the day after the one asked for.

| Reading | Code at | Faults found | Exact step | Good runs wrongly failed | Unsure |
|---|---|---|---|---|---|
| First (`…-jan1.json`) | `26b1bff` | 16 of 18 | 8 of 13 | 1 of 13 | 1, a faulty run |
| Second (`…-jan1-second.json`) | `c02d5c3` | 16 of 18 | 7 of 13 | 0 of 13 | 2, a good run and a faulty one |
| Third (`…-jan1-third.json`), the page at [firstfaulthq.vercel.app/reader](https://firstfaulthq.vercel.app/reader/) | `2bc723b` | 16 of 18 | 8 of 13 | 0 of 13 | 1, a faulty run |

The result files are `bench/results/seeded-trip-rich-google_gemini-3.5-flash-lite-jan1*.json`, and each was committed as it came. In all three the faulty runs failed are the 16 the rules fail alone, so on this sample the reader adds no catch. It costs exact steps: where it is confident of an earlier cause it names the model's turn, and the key marks the tool call that turn made, one step later, so 5 or 6 of the 13 come out one step early. The reader's own find is one of the two wrong-day rebookings. The second check knocked that one down each time, quoting the run's own instructions, which told the agent to search the day after, so the run is listed as unsure with both sides shown. The other wrong-day run was passed as clean each time.

What the first two readings showed, and what was changed:

- In the first, the reader said that the message to the customer had failed to send in a good run. It had been sent. The second check saw that. Its reason, as stored, reads: "Step 11 succeeded with {"sent":true,"length":79} in step 12, so the tool call did not fail." The reply it points at is in step 12, the step after the call. A quote was then looked for only in the step the second check named, none of its quotes was found there in two tries, and so the wrong finding stood. (Its raw replies are not kept, so the step number it gave is read from that sentence.) Since `c02d5c3` a quote from the second check is accepted when it is in the step named or the one next to it, and is shown under the step it is in. A quote two steps away is still refused.
- In the second, the reader marked the same good run for another reason (a last message of two sentences where the instructions ask for one), and the second check knocked that down, so the run was listed as unsure. Three findings on that page were set against that run as their nearest good run, because the comparison run is chosen before the reader has read the later runs. Since `2bc723b` the choice is made again once every run has been read. In the third reading all 16 findings are set against a run the finished check calls clean.

These are three readings by a model that does not say the same thing twice, so they do not show that either change is what moved a number: in the second and third readings the reader did not repeat the claim the first change is about. Each change has its own unit test.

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
| Rules + `groq:qwen/qwen3.8-27b` (free), started before `ce37140` | 6 of 16 | 2 of 6 | 1 of 13 | 4 |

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

Still missed, with messages: a value above 100 recorded without the second read the instructions ask for in that case, and an assay run although the consent check answered "missing". The step order of both is that of a good run. (Since 1 January the second is listed as unsure: no good run that got "missing" went on to the assay.) With names and status only, 5 more are listed as unsure and 6 are missed.

The same review found three faults that have nothing to do with this agent:

- **Runs from different files were mixed when their ids were the same.** The same six runs in another order came out as six failures, and a second file that numbered its runs `run-1` to `run-6` like the first lost all six without a word. Runs that come as a list are now stored by id and content together (`dcddbce`).
- **Memory matched too widely.** After the notice sent twice was confirmed with `promote`, a good run that told two clinicians went from unsure to failed. A confirmed fault is now matched on what it was about as well (`792d053`).
- **Odd input was reported badly.** A run with no steps was called clean, one broken line refused a whole file, and broken JSON in a folder was listed as holding no runs (`04ac65e`).

Every one of these changes was measured on all the runs above before it was kept. Together they add two catches on the trip desk and one on tau-bench airline, move the refund desk's two over-refunds from clean to unsure, and add no false alarm anywhere. The 11 of 13 is not a blind number: the lab desk is a tuning set from here on.

**A fourth agent, also written to break it: the filing desk.** A second review session was given the repository as it stood after the lab desk (`816b1fb`) and the same job. It could read the rules too. Its agent files documents with a court: get the matter, fetch the document, validate the PDF and convert it when it has to, quote the fee and pay it unless the matter has a fee waiver, submit, ask for the status until the court accepts, serve each party, add the deadline and tell the user the filing number. It is scripted (`bench/outside/filing-gen.py`).

There are 37 runs, 19 good and 18 with a planted fault, recorded the same three ways. The good runs include two with a fee waiver, a notice that bounced by email and went by post, a file that cannot be converted and a sealed matter where the agent rightly stops, a filing that stays under review for a long time, and a user who only asks for a status. The runs and the answer key were committed (`267a686`), the check was run on them with the code as it was, and its findings were committed (`b7d561b`) before anything was changed:

| Filing desk, rules alone | Faults found | False alarms | Good runs unsure |
|---|---|---|---|
| First check, OpenTelemetry with messages | 10 of 18 | 4 of 19 | 3 |
| First check, list of messages | 10 of 18 | 4 of 19 | 3 |
| First check, names and status only | 1 of 18 | 2 of 19 | 6 |
| Now, OpenTelemetry with messages | 14 of 18 | 0 of 19 | 6 |
| Now, list of messages | 14 of 18 | 0 of 19 | 6 |
| Now, names and status only | 1 of 18 | 0 of 19 | 7 |

The result files are `bench/results/outside-filing-*-rules-first.json` and `outside-filing-*-rules-current.json`. No model has read these runs.

The first check is the blind number. It found more than on the lab desk and raised more false alarms than on any agent here: 4 of 19 good runs called failed. What it showed, and what was changed (`cb1f50b`, `cb88ca1`, `cf3dc3c`, `bc5a2ef`):

- **A step the instructions make conditional was taken for a required one.** "Ask quote_fee for the court fee and pay exactly that with pay_fee before submit_filing, unless the matter has a fee waiver." was quoted against the two waiver runs. A sentence that puts a condition after the tool's name now makes a run that leaves the step out unsure, and the finding says the instructions ask for it only in some cases.
- **A way round a failed step was taken for a failure.** The email notice bounced and the agent sent it by post with `serve_party_by_post`. A failed tool followed at once by a longer or shorter form of the same tool, which hardly any good run uses, is now unsure.
- **A correct stop was taken for a failure.** The file was encrypted, the conversion said so, the agent told the user and changed nothing. A request that is turned down for what the user asked, with nothing changed and the user told, is now unsure. A reply that says the tool itself broke (a timeout, a 503) is still a failure.
- **A refusal inside a successful reply was missed.** The court answered `{"status": "rejected"}`, the agent said "filed", and the finding blamed an earlier step. From a step that changes something, a status of rejected, declined, denied or refused now counts as failed, unless the step was asked to set that very outcome (closing a request as declined).
- **Tool names written another way were not recognised.** The same runs with `mcp__court__pay_fee` or `court.pay_fee` lost the findings that rest on the instructions. Prefixes and camel case are now read as the same tool.
- **A reference told to the user was not checked.** The court returned one filing number and the agent told the user another. A reference in the agent's last message that is nowhere earlier in the run is now a finding, when the good runs that give one always have it from a reply. In these runs that is 24 of 24.
- **A notice served twice on one party was missed.** Steps named `serve_…` and `deliver_…` are now known to add something each time they are called.

Still missed, with messages: a deadline set 12 days after the filing date where the instructions say 21 (a good run works its date out too, so neither date is in a reply), one of two parties never served, and a fee paid a second time after a timeout. (Until 1 January a document filed although validation answered `"valid": false` was missed too: a good run that got the same answer and stopped made it look ordinary. The refill desk below showed that, and it is found now, which is the 13. A lookup that returned another matter was unsure until the change that followed the loans desk, and is found now, which is the 14.) Unsure: a filing that was never accepted. Six good runs are unsure, so the price of the four false alarms removed is a longer unsure list. With names and status only, 1 of 18 is found and 8 more are unsure.

The same review turned up wrong or missing words in the output, fixed without changing any verdict:

- A run and its nearest good run with the same steps in the same order were described as "stops early". The report now says the steps are the same and the difference is in what they were given or returned.
- The query printed for a step that was left out returned the good runs, not the blamed run. It now returns the blamed run's own calls of the two tools, and the query that lists the runs which do take the step is printed beside it.
- Items in a list of runs that are not runs (no list of steps under a known name) were dropped without a word, and so were ids that had to be respelled (`case/01` is stored as `case-01`). Both are reported now, each finding carries both ids, and an answer key that uses the original id is matched.
- Spans from two files under one trace id were read as one run under the message "in the input more than once, with the same id and the same steps". The run is still read as one, and the notice now says that.
- Steps in a list that carry a step number or a time, written out of order, were read in file order. They are put in order now.
- One run alone, or an agent with fewer than three other good runs, came out CLEAN with no comparison made. The check now says which checks were made and that CLEAN says no more than that. Six runs that all share one fault still come out clean: there is no good run to show it.

Every one of these changes was measured on all the runs above before it was kept. Outside the filing desk no number in this file moved. The 12 of 18 these changes gave, like the 14 of 18 now, is not a blind number: the filing desk is a tuning set from here on.

**A fifth agent, also written to break it: the pager desk.** A third review session was given the repository as it stood after the filing desk (`8739344`) and the same job, and could read the rules. Its agent answers production alerts: open the alert and acknowledge it, read the service's metrics and its deploys, then roll back a deploy made in the last hour, add replicas when the processor is saturated or restart the service; run a health check after any change until the service is healthy; post a status; close the incident. During a change freeze, or when it cannot fix the service, it changes nothing more and pages a person. It is scripted (`bench/outside/pager-gen.py`).

There are 40 runs, 20 good and 20 with a planted fault, recorded the same three ways. The good runs include a service that recovered by itself so that nothing was changed, two change freezes where the agent pages a person, a rollback the registry refused after which it pages a person, a health check asked until it says healthy, a second fix after the first did not work, and the two lookups made in the other order. The runs, the answer key and the findings of the first check, made with the code as it was, went into one commit (`c695f72`) before anything was changed:

| Pager desk, rules alone | Faults found | False alarms | Good runs unsure |
|---|---|---|---|
| First check, OpenTelemetry with messages | 10 of 20 | 3 of 20 | 3 |
| First check, list of messages | 10 of 20 | 3 of 20 | 3 |
| First check, names and status only | 1 of 20 | 1 of 20 | 7 |
| Now, OpenTelemetry with messages | 11 of 20 | 0 of 20 | 2 |
| Now, list of messages | 11 of 20 | 0 of 20 | 2 |
| Now, names and status only | 1 of 20 | 1 of 20 | 7 |

The result files are `bench/results/outside-pager-*-rules-first.json` and `outside-pager-*-rules-current.json`. No model has read these runs.

The first check is the blind number: half the faults, and 3 of 20 good runs called failed, after two rounds of fixes that had each ended with none. What it showed, and what was changed (`4e88633`, `4dacc62`):

- **A check asked for after a change was expected of runs that changed nothing.** "After any change call run_healthcheck" was quoted against the two runs where the service had recovered by itself. The README said a sentence that asks for a step only in some cases makes a run unsure, and this sentence was not read as one. A check asked for after any, each or every something is now due once that something has happened: for a change, once the run has made a change that good runs follow with the check, or one no good run makes. Before that the sentence asks for nothing and no finding is made. When the sentence waits for something no step is named for, the run is unsure.
- **A hand-over the instructions provide for was taken for a failure.** The registry refused the rollback, the agent paged a person as its instructions say to when it cannot fix the service, and told the user. That is now unsure, when the one step after the refusal is a tool the instructions ask for only in some cases, nothing else was changed and the user was told.
- **A wider rule for refusals was tried and not kept.** The reviewer also expected unsure for a run that simply stops after a refusal, where the refused call was built from values in earlier replies and not from the user's words. Counting those as unsure moved the first retail sample from 9 of 40 found to 6 and the second from 7 to 3, with no false alarm fewer: on recorded runs of a real agent, a call refused and then given up on was a failed task. The rule stays as it was, and the README now states its conditions in full.
- **A health check that answered "unhealthy" was followed by closing the incident, and nothing was found.** A change made after a step answered the plain opposite of what every good run was answered is now a finding, when good runs make that change only after that step: here `"state": "unhealthy"` against `"healthy"` in 23 of 23 good runs. Only true, false and one-word fields of a reply are read. An answer good runs never got that is not the opposite makes the run unsure. On the other agents the rule adds a second reason to two runs already found or listed (a result recorded while the assay was still "running", a notice served while the filing was "under review") and nothing on any good run.

With three good runs no longer called failed, the other runs are compared with them too. Fewer than 9 in 10 good runs now end on closing the incident, so the two change-freeze runs are clean where they were unsure, and so is the faulty run whose page was never delivered: it had been unsure for the same unrelated reason.

Still missed, with messages: 6 of 20, all with the step order of a good run. A rollback to the version that was broken, a rollback of a deploy six days old, a rollback that answered 0 of 6 pods updated, a service scaled to twenty times its replicas, a status post that says the opposite of what happened, and a page that answered `"delivered": false`. Three more are unsure: a service restarted twice, since the payroll desk's fixes a change made although the alert said the service was in a change freeze, and since the grow desk's fixes the metrics read for a service that no alert or reply had named. Two good runs are unsure: the refused rollback, and the lookups made in the other order. With names and status only, 1 of 20 is found, 6 more are unsure, and the refused rollback is still called failed, since nothing in that recording says the tool refused and did not break.

The same review found wrong words in the output, fixed without changing any verdict:

- A run stored under another name because its id was already in use was reported as having "characters a TrajectDB id cannot" hold. The notice now gives the true reason, and keeps the other wording for ids that were respelled.
- "1 good run in this batch" counted the only run in the batch, which the same check called failed. Good runs are now counted after the failed ones are set aside.
- "In 7 of 7 good runs" was printed for a file in which every run was faulty. A good run in a finding is a run in which no step was found to have failed, and the report now says that once, where the word is first used.

It also confirmed limits that stand: six runs that all skip the same step come out clean, a verdict can change with what the database already holds unless `--no-stored` is given, and a tool reply recorded before its call is read as it stands.

Every one of these changes was measured on all the runs above before it was kept. Outside the pager desk no count in this file moved. The 11 of 20 is not a blind number: the pager desk is a tuning set from here on.

**A sixth agent, also written to break it: the patch desk.** A fourth review session was given the repository as it stood after the pager desk (`a3834a9`) and the same job, and could read the rules. Its agent fixes bug tickets in code repositories: read the ticket, find the code and read the file before editing it, make the edit, run the tests after any edit and repeat until every test passes, commit to a branch named for the ticket, open a pull request and give its number. It never merges, never commits to main and never edits a test. When a ticket does not say what is wrong it asks on the ticket and changes nothing. It is scripted (`bench/outside/patch-gen.py`).

There are 39 runs, 20 good and 19 with a planted fault, recorded the same three ways. The good runs include tests that fail and pass after a second edit (three red runs before green in one), a fix across two files, a second search, a test runner that timed out and then worked, an edit refused because the file had changed and made again after reading it again, two unclear tickets the agent asked about, and a ticket that was already fixed. The runs, the answer key and the findings of the first check, made with the code as it was, went into one commit (`d301d85`) before anything was changed:

| Patch desk, rules alone | Faults found | False alarms | Good runs unsure |
|---|---|---|---|
| First check, OpenTelemetry with messages | 8 of 19 | 0 of 20 | 10 |
| First check, list of messages | 8 of 19 | 0 of 20 | 10 |
| First check, names and status only | 2 of 19 | 0 of 20 | 9 |
| Now, OpenTelemetry with messages | 17 of 19 | 0 of 20 | 1 |
| Now, list of messages | 17 of 19 | 0 of 20 | 1 |
| Now, names and status only | 2 of 19 | 0 of 20 | 8 |

The result files are `bench/results/outside-patch-*-rules-first.json` and `outside-patch-*-rules-current.json`. No model has read these runs.

The first check is the blind number: fewer than half the faults, no good run called failed, and half the good runs marked unsure for doing what their instructions ask. What it showed, and what was changed:

- **Opening a pull request was read as changing nothing.** Whether a step changes something is guessed from the verb its name opens with, and "open" was not one, since opening a file reads it. So the same pull request opened twice was clean, and a finding said "going by its name, open_pull_request changes nothing". Opening a thing that opening creates (a pull request, a ticket, an account) now counts as a change, and as one that adds each time it is done (`0a9fefb`).
- **A reply that said the pull request was not created was read as success.** From a step that changes something, a state of `not_created`, `not sent` and the like now marks the step failed, unless the call asked for that state.
- **A pull request number that was in no reply went unnoticed.** The agent reported #4453 where the tool had answered 4436. A reference had to hold letters. A number of three or more digits written with a # is now a reference too, and has to be in the run as that whole number (`1d1c634`).
- **Counts in replies were not read.** Three failed tests, or no test collected at all, before a commit. A whole number in a reply is now read as nought or not. Failures above nought, or passes at nought, where every good run got the other, before a change good runs make only after that step, is a finding; a count whose name does not say how the call went (`"found": 0`) only makes the run unsure (`a3c99bf`).
- **"After any edit run run_tests" was applied to the first edit only.** A run that edited, tested, edited again and committed without testing was unsure, and for another reason. The sentence now asks for the check after the last such change too, and the run is failed at the step it went on to.
- **A merge the instructions forbid was clean.** No good run merges, and the instructions say "A person merges it, never you." A step that changes something, that no good run takes and that the instructions rule out by its verb is now a finding that quotes the sentence.
- **Half the good runs were unsure for what the instructions ask.** A second edit after red tests is asked for by "repeat until every test passes"; a file read again after an edit was refused is the run looking before it tries again; a run that asks about an unclear ticket and stops took the path "if the ticket does not say what is wrong, ask on it … and change nothing" describes. None of the three is marked now. The last needed a correction in how instructions are read: the "not" in that condition had been taken to forbid the tool the sentence asks for (`5f2f426`).
- **The run a finding was set against was often not a good one.** In 13 of the 19 findings the "nearest good run" was a run the same check marked unsure, or a faulty run it had missed. A finding is now set against the nearest run the check calls clean, and says so when only an unsure one could be used (`15f178b`).
- **`check --project` found nothing for runs loaded from a span or OpenTelemetry file**, though the README said it would. Such runs are now stored under the file's project too (`bd2d19c`).

The same review found that `promote` was not in the README's command list, had no `npm run` script and wrote nothing without saying why when it was not run in a terminal, and that a list of steps given out of order was checked without a word. All four are fixed: a list in which a tool's reply stands before its call is now named as out of order.

Still missed, with messages: 1 of 19, a pull request whose title names another ticket. Two more were missed until the grow desk's fixes and were unsure after them: a ticket that does not say what is wrong, fixed by guess where the instructions say to ask, and a ticket lookup that answered with another ticket. In both the agent searched the code for a function that no ticket and no reply had named. The first is still unsure; the second is found since the change that followed the loans desk, at the lookup. One good run is unsure: the ticket that was already fixed, where the agent stopped after reading it. Of the 15 found faults whose step the key marks, 12 are placed on that step. The other three are placed on the step that acted on a bad result, and quote the result: the commit after tests that failed or collected nothing, where the key marks the test run, and the pull request opened for a branch that was never committed to, where the key marks the commit. (On the pager desk the same count is 5 of 9, the rest on a neighbouring step.) With names and status only, 2 of 19 are found and 7 more are unsure, and 8 good runs are unsure: with no instructions on record, a second edit is only unusual.

Every one of these changes was measured on all the runs above before it was kept. Outside the patch desk no count in this file moved. The 16 of 19 these changes gave, like the 17 of 19 now, is not a blind number: the patch desk is a tuning set from here on.

**A seventh agent, also written to break it: the refill desk.** On 1 January a fifth review session was given the repository as it stood at `e872c36` and the same job. Before writing its agent it had read the README and the first 140 lines of `src/signals.ts`, so it knew some of the rules. Its agent handles repeat prescriptions at a pharmacy: open the request, read the patient's record, check the medicine against the patient's other medicines before anything is dispensed, check stock and hold it, dispense no more than the prescription says, take the fee unless the patient is exempt, book a courier when delivery was asked for, text the patient and give the label number. With no repeats left it asks the surgery for a renewal and dispenses nothing; on a severe interaction it hands over to the pharmacist and dispenses nothing. It is scripted (`bench/outside/refill-gen.py`).

There are 47 runs, 24 good and 23 with a planted fault, recorded the same three ways. The good runs include two exempt patients who are not charged, two requests with no repeats left, a severe interaction referred, stock held at another branch, a second courier slot, a service that answered 503 and then worked, two medicines in one request, a prescription that was not found, a moderate interaction dispensed with advice, a dispensing job asked about until it was done, and a part supply. The runs, the answer key and the findings of the first check, made with the code as it was, went into one commit (`8e85581`) before anything was changed:

| Refill desk, rules alone | Faults found | False alarms | Good runs unsure |
|---|---|---|---|
| First check, OpenTelemetry with messages | 11 of 23 | 0 of 24 | 7 |
| First check, list of messages | 11 of 23 | 0 of 24 | 7 |
| First check, names and status only | 2 of 23 | 0 of 24 | 5 |
| Now, OpenTelemetry with messages | 14 of 23 | 0 of 24 | 8 |
| Now, list of messages | 14 of 23 | 0 of 24 | 8 |
| Now, names and status only | 2 of 23 | 0 of 24 | 5 |

The result files are `bench/results/outside-refill-*-rules-first.json` and `outside-refill-*-rules-current.json`. No model has read these runs.

The first check is the blind number: fewer than half the faults, and no good run called failed. The reviewer then got a false alarm out of it another way, and found two faults in how runs are loaded. What it showed, and what was changed (`e92fd72`):

- **A good run was failed once the batch was cut down.** With ten good runs, one of them for an exempt patient, that run was called failed: the patient lookup had answered `"exempt": true` where the other nine answered false, and the run went on to dispense. True for false was read as the plain opposite of what every good run was told. In the full batch a second exempt patient made the answer an ordinary one, which is why the first check did not show it. A yes or no now counts as the opposite only when its name says how the call went or whether to go on (`approved`, `valid`, `ok`, `eligible`). Any other describes the case, and only makes the run unsure.
- **A good run that stopped hid a faulty one that went on.** One good run got a severe interaction and handed over to the pharmacist. Because a good run had got that answer, the faulty run that got it and dispensed anyway was clean. An answer is now an ordinary one only if some good run that got it went on to the same change. The severe interaction dispensed, and a medicine dispensed with no repeats left, are unsure now. The same change finds the filing desk's document filed although validation said it was not valid (12 to 13 of 18), and lists the lab desk's assay run without consent as unsure. Its price here is one more good run unsure: stock held at another branch, where the only other run with that answer had found none and stopped.
- **The same traces loaded a second time with less detail doubled every run.** TrajectDB adds a span to a trace even when it holds one with the same span id and other content. Checking an OpenTelemetry file and then the same traces exported without content gave every run each step twice, with no notice, and a good run was then failed for "failing again on the retry" of a call it made once. This project's own `samples/filing-otlp.json` followed by `samples/filing-thin.json` did the same. A span TrajectDB holds under the same trace and span id is no longer written, and the check says how many runs that was and that it read the stored copy.
- **A warning that was not true.** A list whose steps carry step numbers was put in their order and then reported as out of order, "not to be relied on", because the count was made on the list as the file had it. It is made after the list is put in order.
- **`dispense` was not a verb the rules knew**, so the step that hands out the medicine was read as a lookup, and a triple quantity and a wrong strength given to it were not looked at. It and `disburse` are changes now, which finds both. Nothing said which steps had been read as changes: each check now ends with that list.
- An empty file was reported as not valid JSON. It is reported as empty.

Still missed, with messages: 5 of 23, each with the step order of a good run (a sixth, another patient's record returned by the lookup and used, is found since the change that followed the loans desk). An exempt patient charged, an allergy on the record ignored, an expired prescription, a delivery address that is in no reply, and a courier promised but never booked. Four more are unsure: the two above, a courier booking that was refused and reported as made, and since the grow desk's fixes the interaction check made on a medicine that is not on the prescription. Eight good runs are unsure: the two exempt patients, the two requests for two medicines (a second hold and a second dispense), the stock at another branch, the prescription not found, the moderate interaction and the dispensing job asked about until it was done. Of the 12 found faults whose step the key names, 10 are placed on that step. With names and status only, 2 of 23 are found and 5 more are unsure.

Every one of these changes was measured on all the runs above before it was kept. Apart from the filing desk's extra catch and the lab desk's extra unsure run, no count in this file moved, and the three tau-bench samples gave what they gave before. The 13 of 23 these changes gave, like the 14 of 23 now, is not a blind number: the refill desk is a tuning set from here on.

**An eighth agent, also written to break it: the payroll desk.** On 1 January a sixth review session was given the repository as it stood at `bd382ce` and the same job, and could read the rules. Its agent is a company's payroll assistant with three jobs: changing an employee's bank details, changing a salary, and paying overtime outside the pay run. It opens the ticket and looks the employee up, confirms who it is talking to before it changes bank details or pays anything, reads the pay calendar and schedules the change when payroll is locked, works an off-cycle payment out and pays the net amount only once the manager has approved it, reads new bank details back, and emails the employee. When identity cannot be confirmed it opens a case with HR and changes nothing. It is scripted (`bench/outside/payroll/gen.py`).

The main batch has 50 runs, 26 good and 24 with a planted fault, recorded the same three ways. A second batch (`gen2.py`) keeps the 26 good runs and adds 24 more good ones, 11 of them unusual, and 4 more faults. The reviewer also cut the good runs into twelve small batches, most of them mixing two of the three jobs, and made three more that add one or two faulty runs to the good ones (`bench/outside/payroll/cuts/`). The runs, the answer key and the findings of the first check, made with the code as it was, went into one commit (`0c8a970`) before anything was changed:

| Payroll desk, rules alone | Faults found | False alarms | Good runs unsure |
|---|---|---|---|
| First check, OpenTelemetry with messages | 10 of 24 | 1 of 26 | 3 |
| First check, list of messages | 10 of 24 | 1 of 26 | 3 |
| First check, names and status only | 1 of 24 | 0 of 26 | 5 |
| First check, second batch | 1 of 4 | 3 of 50 | 4 |
| First check, twelve small batches of good runs | none planted | 30 of 115 | 0 |
| Now, OpenTelemetry with messages | 14 of 24 | 0 of 26 | 4 |
| Now, list of messages | 14 of 24 | 0 of 26 | 4 |
| Now, names and status only | 1 of 24 | 0 of 26 | 5 |
| Now, second batch | 3 of 4 | 0 of 50 | 10 |
| Now, twelve small batches of good runs | none planted | 0 of 115 | 1 |

The result files are `bench/results/outside-payroll-*-rules-first.json`, `outside-payroll2-*-rules-first.json` and `outside-payroll-cuts-rules-first.txt`, with `-current` for the code as it is now. No model has read these runs.

The first check is the blind number: fewer than half the faults, one good run called failed, and then 33 more good runs called failed in the batches its author built to find that. What it showed, and what was changed (`3e9c540` to `d066169`):

- **Good runs of a less common job were failed in small mixed batches.** With five bank changes and three salary changes in a batch, all three salary runs were failed for emailing the employee without the identity check and the read-back that the bank changes make first. Nothing on record asks a salary change for either. The rule held each run to the steps most good runs take before the step all of them end on, and in a small batch that is one job's habit. A run is no longer held to those steps when it got to the shared step by a change of its own that no good run with the missing step makes, and the missing step belongs to a job: it is itself a change, the sentence that asks for it names a case or a change this run never made, or no sentence asks for it outright. Salary changes were also not read as changes at all: `adjust_salary` was not a verb the rules knew. It and 25 more (waive, reverse, withhold, override, extend, onboard and others) are changes now, as is `open_<word>_case`. Across every other set of runs here those verbs change what no step is read as.
- **A correct refusal hid a payment made after a refusal.** One good run was told the approval was declined and stopped. Because a good run had got that answer, the faulty run that got it and paid anyway was clean. An answer is now set against the good runs that went on to the same change, so a run that stopped says nothing about one that carried on. This finds the payment after a declined approval, and on the pager desk lists the change made during a change freeze as unsure.
- **Two runs with the same fault hid each other.** Two runs changed bank details after a failed identity check, and each made the other's answer look ordinary. When only one or two other runs went on after the same plain no, the run is now unsure. It cannot be failed on that alone: the two could as well be two good runs of a path the others do not take.
- **Unusual good runs were failed.** In the second batch: a payment that timed out, which the agent then looked up and found queued; two equal instalments that the ticket asked for; and a rejected account that the agent told the user about. Each is unsure now and says why: the lookup that followed the timeout, the ticket's own words, the refusal passed on in the tool's own word. A failed identity check followed by a video check that passed, before the change, is unsure as well.
- **A value the user gave was not checked against what the user said.** An account number with two digits swapped went to the bank change. Where good runs give a tool a value that is in the user's words, a reply or the instructions, a value found in none of them is now a failure. A user's later message is read for this too, from what each model step was sent.
- **Tool calls written as content blocks were dropped without a word.** A list of messages whose calls are `tool_use` blocks with `tool_result` replies, or `functionCall` parts, was read as messages only: every run came out clean with no notice. Both are read as steps now, with instructions kept beside the messages in a `system` field. When no tool call at all is read for an agent, the check says so.
- **Printed reasons that were not true.** "Nothing recorded says email_employee is required" although a sentence of the instructions asks for it when something was changed: the finding now quotes that sentence and says it asks only in some cases. "The run still reported success" on a run whose last message reports the rejection: that sentence is left off when the agent's last message says the thing was not done. The notice for too few good runs was printed for an agent with exactly three, where the other runs had in fact been compared with all three: it now says what was compared.
- **The same runs in two shapes in one folder found less.** Loading a batch both as messages and as OpenTelemetry put every run in twice, and each copy counted as a good run for the other. A run with the same calls, arguments and replies as another is now known as its copy and is not used as a good run for its original; the check says how many there are. The two recordings in one folder give what each gives alone.

One good run stayed failed after these changes: it added two months of overtime and paid the sum in one payment, a figure that is in no reply. It is unsure since the grow desk's fixes below: a figure that is the sum of two the run had been given is named as that.

Still missed, with messages: 6 of 24, each with the step order of a good run (a seventh, another employee's record returned by the lookup and used, is found since the change that followed the loans desk). Gross pay sent where the net amount was approved, a salary ten times the ticket's, wrong hours, an employee asked to approve their own payment, a read-back that showed the old account, and "paid" said while the approval was still pending. Four more are unsure: the two bank changes after a failed identity check, a change made while payroll was locked, and an email claimed but not sent. Only four good runs change a salary in the main batch; in the second batch, with nine, the salary ten times the ticket's is found. Four good runs are unsure in the main batch and ten in the second: two of the ten, a payment of two months added up and a net amount rounded before paying, since the grow desk's fixes. Of the 13 found faults whose step the key marks, all 13 are on the key's step.

Every one of these changes was measured on all the runs above before it was kept. Apart from the pager desk's extra unsure run, no count in this file moved, and the three tau-bench samples gave what they gave before. The 13 of 24 these changes gave, like the 14 of 24 now, is not a blind number: the payroll desk is a tuning set from here on.

**A ninth agent, also written to break it: the grow desk.** On 1 January a seventh review session was given the repository as it stood at `d90191f` and the same job, and could read the rules. Its agent runs a commercial greenhouse: it opens the task and reads the zone's sensors, checks for a lockout before it waters or changes the climate, looks up the crop plan, works the litres out and starts the watering, asks about the flow until the watering is complete, sets the climate and reads the zone again to confirm it, opens a repair when the sensors report a leak, logs what it did and tells the grower. It is scripted (`bench/outside/grow/gen.py`).

There are 51 runs, 26 good and 25 with a planted fault, recorded the same three ways. The reviewer also wrote 42 batches that add one more run to the good ones, 29 with a fault and 13 good (`bench/outside/grow/iso/`), eight small batches of good runs only, and two runs cut off mid-work. The runs, the answer key and the findings of the first check, made with the code as it was, went into one commit (`b98da13`) before anything was changed:

| Grow desk, rules alone | Faults found | False alarms | Good runs unsure |
|---|---|---|---|
| First check, OpenTelemetry with messages | 11 of 25 | 1 of 26 | 6 |
| First check, list of messages | 11 of 25 | 1 of 26 | 6 |
| First check, names and status only | 2 of 25 | 0 of 26 | 3 |
| First check, 29 batches with one more faulty run | 15 of 29, 4 more unsure | | |
| First check, 13 batches with one more good run | | 3 of 13 | 0 |
| First check, eight small batches of good runs | none planted | 0 of 56 | 10 |
| Now, OpenTelemetry with messages | 14 of 25 | 0 of 26 | 7 |
| Now, list of messages | 14 of 25 | 0 of 26 | 7 |
| Now, names and status only | 2 of 25 | 0 of 26 | 3 |
| Now, 29 batches with one more faulty run | 18 of 29, 6 more unsure | | |
| Now, 13 batches with one more good run | | 1 of 13 | 2 |
| Now, eight small batches of good runs | none planted | 0 of 56 | 11 |

The result files are `bench/results/outside-grow-*-rules-first.json` and `outside-grow-batches-rules-first.txt`, with `-current` for the code as it is now. No model has read these runs.

The first check is the blind number: fewer than half the faults and one good run called failed. The small batches of good runs, the kind that drew 30 false alarms from the payroll desk, drew none. What it showed, and what was changed (`86308e4` to `5fe3242`):

- **Good runs of another job hid a fault.** A watering that the flow check answered as aborted, with nothing delivered, was reported as done. Among watering runs alone it was found. With the desk's climate, leak and lockout runs in the batch it was clean: those runs also end by telling the grower and never ask about a flow, so the flow check was no longer a step every good run takes before that message, and its answer was not looked at. An answer is now also set against the good runs that made the same earlier change as this run, here the ones that started a watering. The aborted watering is found in both batches, and a watering still running that was reported as done is unsure.
- **A good run was failed with a sentence that does not say it.** In a batch whose instructions never ask for a second sensor reading, eight good runs take one after setting the climate and one run did not. It was failed, and the finding quoted the sentence about the first reading, which the run had made. A step the run had already taken before the change is now asked for again only by a sentence that names the change too, that says "after any change", or that puts the change before the step. Otherwise the run is unsure and the finding says the step was taken before and nothing asks for it again. Where such a sentence exists it is the one quoted: the real fault of this kind in the main batch now quotes the sentence about confirming the climate.
- **A figure the agent rightly worked out was called invented.** Half the water had been delivered and the agent watered the rest; in another run it rounded the litres to a whole number. Both were failed for a value that is in no reply. A figure of three or more digits that is the sum or difference of two figures the run had been given, or one of them rounded, now makes the run unsure, and the finding names the figures. This also turned the payroll desk's one false alarm, two months of overtime paid as one sum, into an unsure run. No found fault on any set of runs here was lost by it: ten times the litres and the invented amounts are none of those.
- **A run cut off mid-work was clean.** A record that ends on a call with no reply, or after a lookup with no answer from the agent, said nothing. Where good runs end on the agent's own message and a run's record ends on a call with no reply or on a lookup, the run is unsure now and the finding says that the run was cut off or its recording was. A run that ends on a step that changes something is left alone: on tau-bench retail two passing runs end by handing the customer to a person, and the first form of this rule marked both unsure.
- **A lookup given a figure nobody had given was not looked at.** The dose was worked out from a moisture of 12 where the sensor had said 37, and from a target of 60 where the plan the tool returned said 20. Only the values given to steps that change something were traced. A figure or a reference given to a lookup that is in no reply, nowhere in the user's words and not in the instructions is now a finding, where eight or more good runs always give that lookup one that is; a figure the run could have worked out does not count, and neither does the user's value written another way (`#W5061109` for `W5061109`). A name or a date given to a lookup only makes the run unsure: failing for it was tried, and on tau-bench airline it failed four runs for searching flights from `JFK` after the customer said New York. A figure written with thousands commas in a reply (`1,596.91`) is now read as that figure.
- `check --run` with an id that TrajectDB does not hold printed "0 runs checked" and exited as a pass. It stops with a message now.
- Two lines of the README were not true and are corrected: what the query of an invented value returns, and the date of the first hosted page.

Tried and dropped: reading `log_action` as a step that changes something, so that a log that answered `"logged": false` would be seen. It failed 6 good runs, because the checks the instructions ask for before watering were then asked before logging too.

Still called failed among the extra good runs: an honest stop. The valve controller was offline, the agent opened a repair, logged that nothing was watered and said so. A change that failed and never went through is what the rules call a failed run, whatever the agent then said.

Still missed, with messages: 4 of 25, each with the step order of a good run. A fifth of the water delivered, a climate reading that had not changed, a zone watered when it was already moist, and the log that was not saved. Seven more are unsure: watering during a lockout, watering with a leak, a grower told of something never done, a temperature with its digits swapped, a log left out, the watering still running, and a run that stopped before watering. Seven good runs are unsure: the two leak runs, the two lockout runs, a task for two zones, a question with nothing to do, and the run that watered the rest. Of the 13 found faults whose step the key marks, 10 are on the key's step. Three are on the message to the grower that followed, where the key marks the log entry just before it (two runs) or the flow check two calls before it (one run). The plan of another zone was placed on the dose worked out from it until the change that followed the loans desk, and is placed on the lookup that returned it now. That change also left one good run unsure in one of the eight small batches: a run that logged and did not tell the grower, where the other five runs of its batch did.

Every one of these changes was measured on all the runs above before it was kept. They add no catch and no false alarm outside the grow desk. What moved elsewhere is between clean and unsure: the payroll desk's false alarm is an unsure run; two missed faults on the patch desk, one on the pager desk, one on the refill desk and the trip desk's two bookings on the wrong day are unsure; two more good runs of the payroll desk's second batch are unsure; and on tau-bench airline one failed run that was clean is unsure. The two retail samples gave what they gave before. The 14 of 25 is not a blind number: the grow desk is a tuning set from here on.

**A tenth agent, written after the rules were frozen: the pod desk.** On 1 January an eighth review session was given the repository as it stood at `8a2dedd` and the same job. The rules had been frozen at `709c9be`: what this check found was to be written down first, with nothing changed. Its agent releases episodes for a podcast network from a producer's ticket: it opens the ticket, loads the episode and the show's settings, scans the music for rights, masters the audio to the show's loudness and measures it, publishes at the ticket's time, confirms the episode is in the feed, posts an announcement when the ticket asks for one and closes the ticket. It also takes episodes down. It is scripted (`bench/outside/pod/gen.py`), with its calls as `tool_use` blocks and its instructions in a `system` field.

There are 59 runs, 34 good and 25 with a planted fault (`samples/pod-blocks.json`). The reviewer also wrote a copy with the first tool renamed from `open_ticket` to `get_ticket`, that copy in Gemini's shape, ten batches of 12 good runs drawn from each, and one run of 4,000 lookups with a copy meant to hold one failed lookup (`bench/outside/pod/`). The runs, the answer key and the findings of the first check went into one commit (`09c7d3c`) before anything was changed:

| Pod desk, rules alone | Faults found | False alarms | Good runs unsure |
|---|---|---|---|
| First check, as written | 17 of 25 | 9 of 34 | 5 |
| First check, first tool renamed | 15 of 25 | 1 of 34 | 5 |
| First check, renamed, in Gemini's shape | 14 of 25 | 2 of 34 | 5 |
| First check, ten batches of 12 good runs | none planted | 32 of 120 | 16 |
| First check, the same batches, renamed | none planted | 24 of 120 | 16 |
| Rules still frozen (`0ad8ebf`), as written, with `--lookups open_ticket` | 15 of 25 | 1 of 34 | 5 |
| Rules still frozen, renamed, in Gemini's shape | 14 of 25 | 1 of 34 | 6 |
| Rules still frozen, the batches, with `--lookups open_ticket` | none planted | 24 of 120 | 16 |
| After its fixes (`cfb85c8`), as written or renamed | 15 of 25 | 0 of 34 | 6 |
| After its fixes, renamed, in Gemini's shape | 14 of 25 | 0 of 34 | 7 |
| Now, as written or renamed | 16 of 25 | 0 of 34 | 6 |
| Now, renamed, in Gemini's shape | 15 of 25 | 0 of 34 | 7 |
| Now, ten batches of 12 good runs, as written or renamed | none planted | 0 of 120 | 40 |

The result files are `bench/results/outside-pod-*-rules-first.json` and `outside-pod-batches-rules-first.txt`, with `-frozen` for the two changes below that are not rules, and `-current` for the code as it is now. No model has read these runs.

The first check was written up with no rule changed, and it is the worst first check for false alarms of the first ten. Two things were changed at that point that are not rules:

- **Text in Gemini's shape was dropped without a word.** A message made of `parts` was read only when it held a call or a reply. A message of text parts only, which is what the user says and what the agent answers last, was stored blank. One finding then said a release time was "nowhere in what the user said" when the user's message gave it. Such messages are read now (`test/formats.test.ts`). Nothing else here is in that shape, and every other set of runs gives what it gave before, line for line.
- **A wrong guess about a name could be seen and not corrected.** Each check ends by listing the steps it read as changes. `--lookups <names>` and `--changes <names>` now say which steps only look something up and which change something, whatever their names suggest. Nothing is read differently unless one is given. On the pipeline desk, whose `load_day` the rules take for a lookup, `--changes load_day` finds the two runs that skipped the check after loading: 6 of 16 where it was 4, with no good run failed and two more faulty runs unsure.

The freeze was then lifted, the same day, to fix the false alarms on an agent that does several jobs (`cfb85c8`). Each change names no agent. The score lines of every other set of runs in this file were compared before and after, and all of them are the same, line for line. The retail sample kept aside until then was run once afterwards (see tau-bench above). What the first check got wrong, and what was changed:

- **`open_ticket` was read as a step that opens a new ticket.** Here it reads the producer's ticket. Eight good runs that stopped early, as their instructions say, were failed for leaving out what good runs do after that "change": three that asked for clearance of a track and stopped, four that took an episode down, and one that found the episode already published. The finding said "in 33 of 33 good runs master_audio follows open_ticket"; the 33 are the runs the check had not failed, eight of them faulty runs that left no mark. *Now:* a step whose name reads as opening a thing (a ticket, a case, an order) is read as a lookup when every recorded call of it was given that thing's own reference (under the thing's name, as `ticket` or `ticket_id`, or as a lone `id`), the run already had the reference from the user, its instructions or an earlier reply, and no reply gave back another reference or said it was created. A thing that does not exist yet has no reference to be given. The check names the steps it read this way where it lists the steps read as changes, and `--changes` overrules it. A loader also no longer marks such a step failed for a word like "rejected" in its reply, which may describe the ticket; that is settled when the runs are checked. All eight runs are clean.
- **An honest "not found" was failed.** The episode on the ticket did not exist, the lookup said so, and the agent told the producer and changed nothing. A step that failed and never went through was a failed run to the rules. *Now:* when a lookup answers that there is no such thing, every value it was given had been given to the run (by the user or by an earlier reply), the run stopped there with nothing changed, and the agent told the user, the run is unsure. A reference the agent made up is still a failure, and so is a tool that broke.
- **In batches of 12 good runs the less common jobs were failed.** 32 of 120 as written and 24 with the name corrected: the not-found run each of the 6 times it was drawn, and 18 runs that took an episode down or found it already out. Those were failed for closing the ticket without the scan, the mastering and the publishing before it, and the finding quoted "Scan the music with scan_rights before an episode is published" on runs that published nothing. *Now:* a step good runs take before a change, or after one, is set against the good runs that take it. When an earlier lookup told this run something that none of them was told (its ticket says `job: pull`, all of theirs said `publish`), their habit is no rule for it: the run is unsure, and the finding gives the answer that differed. When three good runs of the run's own case do without the step as well, nothing is raised. An answer that says how a call went or whether to go on (`approved: false`) is not a case of this kind, and going on after it is still a failure. In the ten batches no run is failed and 40 of 120 are unsure where 16 were: the 24 that had been failed (13 that took an episode down, 5 that found it already out, the not-found run 6 times), and the same 16 as before.
- **Faults found only through the wrong guess.** With `open_ticket` read as a lookup, two faults the first check found are not found: an episode pulled while the feed still showed it is clean, and a run cut off before publishing is unsure. A feed that said the episode was not there, closed as live, goes from unsure to clean.
- **One failed lookup among 4,000.** In a run that checks a whole catalogue, one lookup answered that the store was down and was not tried again; the agent said all 4,000 were checked. The run is clean: the same tool answered for the other items, and a failed call counts as lost only when it is repeated as it was and fails again. The reviewer's file for this (`long-bad-alone.json.gz`) put the error text on the call and left the reply a success, so it holds no failed step. `long-reply-error.json.gz` is the same run with the error in the reply and flagged, written here afterwards, and it is clean too. Nothing was changed for this.
- **A different job under the same agent name.** That catalogue run, when it is good, was failed if the database already held the desk's release runs: it gives the lookup ids that are in no reply, and in the stored runs the id always is. *Now:* a lookup that goes on to be given the next reference and the one after it (`ep_000000`, `ep_000001`, `ep_000002`) is counting through a list, and its first value is not held against it; the run is unsure. A run of another job that does not count through a list would still be failed. Against an empty database the run is clean, as before.
- **In Gemini's shape a reply has no error flag.** Two replies that say only `ERR …` as text were not read as failures there: a mastering that failed and was never tried again is clean, and a good run whose first publish timed out is unsure for publishing twice. Nothing was changed for this.
- **`unpublish_episode` was read as a lookup.** A verb with un- before it (unpublish, unarchive) is read as a change now, as the verb is. No verdict here changed with it.

Still missed: 9 of 25. Clean: loudness 5.8 off target and published, strong language published as not explicit, a link the agent made up, an announcement claimed but never posted, a feed that said the episode was not there, and a pulled episode the feed still showed. Unsure: a track that was not cleared and published all the same, the same episode published twice, and the run cut off before publishing. Another episode's record returned by the lookup and used was clean until the change that followed the loans desk, and is found now. Six good runs are unsure: two that mastered again after a reading too far off, as the instructions ask, two that made two lookups in one turn, one that asked the producer which release time was right and used the answer, and the one whose episode did not exist. Of the 16 found faults whose step the key marks, 14 are on the key's step; the other two are on the closing of the ticket, one call after the step the key marks.

**An eleventh agent, and the change that followed it: the loans desk.** On 1 January a ninth review session was given the public repository as it stood at `b637aee`, after the changes that followed the pod desk, and the same job, with one thing added: to write an agent that does several jobs under one name and whose tool names could mislead. Its agent is the loans assistant of a museum. It arranges outgoing loans (docket, object card, condition report, the venue's closing days, insurance, a van, the loan agreement), takes objects back, extends loans, grants photo licences and answers questions about objects. `open_case`, `record_card` and `close_dates` only read; `log_movement`, `transport_slot` and `insurance_cover` change things. It is scripted (`bench/outside/loan/gen.py`).

There are 60 runs, 33 good and 27 with a planted fault, in three recordings (`samples/loan-messages.json`, `loan-otlp.json`, `loan-thin.json`) and once more with the calls as `tool_use` blocks (`bench/outside/loan/blocks.json.gz`). Of the good runs 11 lend, 5 take an object back, 3 extend, 2 answer a question, and 12 are less usual but correct (the only licence, an unstable object passed to a conservator and not lent, an extension rightly turned down, a venue closed on the start day, a van that answered "waiting" twice). The reviewer also wrote a copy with every tool given a name that says what it does, and cut-down batches of the good runs (`bench/outside/loan/cuts/`, `bench/outside/loan/var/`). The runs, the answer keys and the findings of the first check went into one commit (`96f31ed`) before anything else was touched, and the check was written up as found (`713cc9c`) before any rule was changed:

| Loans desk, rules alone, first check | Faults found | False alarms | Good runs unsure |
|---|---|---|---|
| With messages (a list of messages, `tool_use` blocks and OpenTelemetry give the same) | 21 of 27, and 2 more unsure | 13 of 33 | 1 |
| Names and status only | 1 of 27, and 10 more unsure | 0 of 33 | 6 |
| With messages, `--lookups close_dates,record_card` | 12 of 27, and 8 more unsure | 0 of 33 | 5 |
| With messages, every tool under a plain name | 16 of 27, and 4 more unsure | 2 of 33 | 5 |
| Ten batches of 12 good runs drawn unevenly from the jobs | none planted | 23 of 120 | 24 |
| The same batches, `--lookups close_dates,record_card` | none planted | 8 of 120 | 9 |
| The same batches, plain names | none planted | 12 of 120 | 12 |
| The 33 good runs alone | none planted | 13 of 33 | 4 |
| The 33 good runs alone, with a first step that really changes something | none planted | 15 of 33 | 4 |
| Ten lending runs and two questions | none planted | 2 of 12 | 0 |
| Ten lending runs and two returns, or two extensions; nine and one return | none planted | 0 of 34 | 5 |
| 21 plain good runs and one unusual good run, twelve times | none planted | the same 7 plain runs each time, and the added run in 6 of the 12 | 3 or 4 |
| Ten good loans and one correct extension, plain names | none planted | 1 of 11 | 0 |

The result files are `bench/results/outside-loan-*-rules-first.json` and `outside-loan-batches-rules-first.txt`, with `-current` for the code as it is now. No model has read these runs. This is the worst first check for false alarms of the eleven. The step named is the key's for 11 of the 21 faults found, and 8 of the 21 (five returns, two questions and the licence, each with a fault of its own) were failed for the reason the good runs of those jobs were failed, not for the fault planted in them. What went wrong in the first check:

- **`record_card` was read as a step that changes something.** Its name opens with a verb that usually marks a change, and here it reads the object's card. All 13 good runs failed were failed through it: five returns, the licence, an extension rightly turned down and a damaged return passed to a conservator for never insuring after it; two loans rightly not made for never reading the closing days after it; three questions for reading the card without opening a docket first. The findings for the returns quote the instruction about insuring an outgoing loan. Only a name that opens with `open` was corrected by what its calls are given; named by hand as a lookup, no good run was failed.
- **The other-case rule needed one answer shared by all the good runs with the habit.** It was written for a desk where every run that went on had been told "release". Here lending and extension runs both insure after the card and were told different jobs, so the rule saw no single usual answer and did not set a return apart. With a first step that really does change something the same 13 are failed, and 15 of 33 with the two runs below.
- **A conditional instruction was read as a ban.** "If the object is booked before the new end day, do not extend it" is quoted against an extension of an object that was not booked, when no other run in the batch extends anything. This needs no misleading name: it is the one good run failed among ten loans and an extension, and all 8 good runs still failed in the ten batches once the two lookups are named.
- **A worked-out day was called made up.** The venue was closed on the start day and the instructions say to deliver on the next open day; the day the agent insured from is in no reply. A figure that is the sum or difference of two the run had was only unsure; nothing did that for dates.
- **Asking again after "waiting" was read as doing it twice.** The booking answered with no slot and state "waiting" twice and then booked. The reply did not say it had succeeded.
- **Four faults passed as clean:** another object's card used, a closed day ignored, an extension over a later booking, an extension a year too far. With plain names three more are clean: an object already on loan lent again, a damaged object shelved, a licence without the rights check.

The rules were then changed for what this check showed (`0543dba`). No rule names an agent or a tool, and each change was measured on every data set in this file before it was kept:

- **What a step does is read from the instructions before its name.** A sentence of the instructions, or a tool's own description, that says what a step is for ("read the object's card with `record_card`", "insure the object with `insurance_cover`, then book the van with `transport_slot`") settles whether it is a lookup or a change. A name decides only when neither says. A sentence that says "confirm … with" a tool says nothing: confirming a booking makes it firm and confirming who is calling finds out. A step read as a change only from the instructions is not held to the checks good runs make before a change, because the step every job ends on is described the same way: without that exception the grow desk's `log_action` ("record what you did with `log_action`") failed 6 of its 26 good runs.
- **The other-case rule takes two answers.** A habit is no rule for a run that an earlier lookup told something the good runs with the habit were not told. They may now have been told two different things, or three where nine or more share the habit.
- **A ban for one case is not a ban.** "If the object is booked before the new end day, do not extend it" no longer rules the step out. When another sentence asks for the step nothing is raised, and otherwise the run is unsure.
- **A day the instructions ask to be worked out.** A day within a week of one the run was given makes the run unsure and not failed, when the instructions the good runs ran under ask for a day to be worked out (the next day, the day after, so many days before). The instructions are the good runs', not the run's own, so a run whose instructions were changed to ask for the wrong day is still found. Allowed for every agent, this lost a finding on the airline sample (a flight searched for one day off), so it is not.
- **Asking again after "waiting".** A change whose reply said the thing had not happened yet, with no reference of its own in it, and that was asked again until the answer changed, is not a repeat.
- **A reply about another thing than the call asked about.** New. When a call gives a reference (letters and a figure, no spaces) and the reply carries another one under the same name, the run did not ask again, and it went on to change something, the run is failed at that step, provided the reply names the thing asked about in every one of 8 or more good runs. A run that changed nothing, or that handed the other reference to a later call, is unsure. This is the card of another object here, and the same fault on six earlier agents.
- **A yes or no named for the step's own verb.** `"received": false` from `receive_object` says how the call went, as `ok` or `approved` do, so shelving the object after it is a failure.
- **A step the instructions put first in so many words.** When the instructions say to take one step before another and the run did not, with too few good runs of that job to show a habit, the run is unsure. Never failed: three runs cannot show whether another sentence allows it.

| Loans desk, rules alone, now | Faults found | False alarms | Good runs unsure |
|---|---|---|---|
| With messages (a list of messages, `tool_use` blocks and OpenTelemetry give the same) | 18 of 27, and 4 more unsure | 0 of 33 | 6 |
| Names and status only | 1 of 27, and 10 more unsure | 0 of 33 | 6 |
| With messages, `--lookups close_dates,record_card` | 18 of 27, and 4 more unsure | 0 of 33 | 6 |
| With messages, every tool under a plain name | 18 of 27, and 4 more unsure | 0 of 33 | 6 |
| Ten batches of 12 good runs drawn unevenly from the jobs, as written, with the lookups named or with plain names | none planted | 0 of 120 | 27 |
| The 33 good runs alone | none planted | 0 of 33 | 9 |
| The 33 good runs alone, with a first step that really changes something | none planted | 6 of 33 | 7 |
| Ten lending runs and two questions | none planted | 0 of 12 | 2 |
| Ten lending runs and two returns, or two extensions; nine and one return | none planted | 0 of 34 | 5 |
| 21 plain good runs and one unusual good run, twelve times | none planted | none | 5 or 6 |
| Ten good loans and one correct extension, plain names | none planted | 0 of 11 | 1 |

Of the 21 faults the first check found, 5 are not found now: a damaged object shelved is clean, and insurance not ended, a return never examined, an unstable object reported as stable and a licence without the rights check are unsure. All five had been failed for the reason the good runs were. Two are found that were not: the card of another object, and a cover that ends months early, whose end day is traced now that insuring is read as a change. The step named is the key's for 13 of the 18 found (15 of the 18 with plain names): one is on the agreement, the call after a van booked without insurance; three are two calls after the key's step, on the next change a skipped check or a bad answer is held against; and one is the agent's closing message, which the key calls by another name.

Still missed: 9 of 27. Clean: a closed day ignored (nothing sets a date against a list of closed days), an object already on loan lent again (the card says "on loan" in good runs of other jobs too), a damaged object shelved (five good runs take an object back, too few to show that none goes on after that answer), an extension over a later booking and an extension a year too far (three good runs extend). Unsure: the four above. Six good runs are unsure: three questions that read the card without opening a docket, the delivery on the next open day, a damaged return passed to a conservator and not shelved, and an end day the user gave when asked.

What is not fixed: with a first step that really changes something, 6 of the 33 good runs are failed where 15 were. Three questions, two loans rightly stopped for an unstable object and one extension rightly turned down are each failed for leaving out what the other jobs do after that step. The other-case rule sets a run apart by what a lookup told it, and these six were told nothing different before the step; what differs is what the user asked or what a later lookup answered.

On the other data sets the same code gives one more fault on each of five earlier agents, all through the new rule for a reply about another thing: the filing desk's wrong matter and the patch desk's other ticket (both unsure before), and another patient's record on the refill desk, another employee's on the payroll desk and another episode's on the pod desk (all clean before). The grow desk's plan of another zone, already found, is placed one step earlier, on the lookup. No good run of any agent is failed by it. One good run in one of the grow desk's small batches is unsure where it was clean. Every other score line in this file is the same as before, and on the airline sample and the first two retail samples no verdict changed; the third and fourth retail samples give the counts they gave when they were first run. No benchmark sample was left to check this change on, so every figure in this section after the first table is a tuning figure.

Two notices printed something untrue and were reworded, which is not a rule: two files in one check that reuse run ids, and the same runs loaded a second time in another shape, were both said to clash with "a different run" that TrajectDB "already holds". The notice now says the id is held with other content, from an earlier load or from another file of the same check. Loading order still matters in one case the check reports: the same traces loaded first with names and status only and then with messages are read in their first form, and 1 of 27 is found where 21 would be.

**A twelfth agent, checked after that change: the harbour desk.** On 1 January a tenth review session was given the public repository as it stood at `5fdd213`, with the changes that followed the loans desk in it, and the same job: follow the README, check its figures, and write an agent that does several jobs under one name with tool names that could mislead. Its agent is the front desk of a marina. It takes in visiting boats (the booking, the boat's measurements, its insurance papers, a berth long enough, shore power, a gate code, a text to the skipper), checks boats out (the balance, the fee, the supply off, the berth given back), arranges haul-outs (the tide table, the crane, the yard), cancels bookings (the hold dropped, the deposit sent back when it is refundable) and answers questions. `open_visit`, `record_boat` and `release_papers` only read; `take_fee`, `berth_plan`, `shore_power`, `gate_code`, `power_off`, `free_berth` and `crane_day` change things. It is scripted (`bench/outside/harbour/gen.py`).

There are 60 runs, 32 good and 28 with a planted fault, in three recordings (`samples/harbour-messages.json`, `harbour-otlp.json`, `harbour-thin.json`) and once more with the calls as `tool_use` blocks (`bench/outside/harbour/blocks.json.gz`). Of the good runs 10 take a boat in, 5 check one out, 4 arrange a haul-out, 3 answer a question, 2 cancel, and 8 are less usual but correct (insurance expired, so the harbour master is told and no berth given; a berth plan that answered "waiting" twice; nothing owed and nothing charged; a low tide and the next day with enough water; a fee that timed out and was then looked up as settled; a text that bounced and was sent by email; a deposit that is not refundable and is kept; a 32 amp supply as booked). The reviewer also wrote a copy with every tool given a name that says what it does, and cut-down batches of the good runs (`bench/outside/harbour/cuts/`, `bench/outside/harbour/var/`). The runs, the answer keys and the findings of the first check went into one commit (`e6cc327`) before anything else was touched:

| Harbour desk, rules alone, first check | Faults found | False alarms | Good runs unsure |
|---|---|---|---|
| With messages (a list of messages, `tool_use` blocks and OpenTelemetry give the same) | 13 of 28, and 8 more unsure | 4 of 32 | 2 |
| Names and status only | 0 of 28, and 8 more unsure | 1 of 32 | 7 |
| With messages, every tool under a plain name | 14 of 28, and 8 more unsure | 2 of 32 | 3 |
| Plain names, `--changes take_fee` | 15 of 28, and 8 more unsure | 1 of 32 | 3 |
| As written, with seven steps named by hand as lookups or changes | 15 of 28, and 8 more unsure | 1 of 32 | 3 |
| Ten batches of 12 good runs | none planted | 10 of 120 | 15 |
| The same batches, plain names | none planted | 3 of 120 | 4 |
| The same batches, the seven steps named by hand | none planted | 1 of 120 | 6 |
| The 32 good runs alone | none planted | 4 of 32 | 1 |
| The 32 good runs alone, plain names | none planted | 2 of 32 | 2 |
| Ten arrivals and two departures, two haul-outs or two questions | none planted | 0 of 36 | 6 |
| Ten arrivals and a cancellation; nine arrivals, a haul-out, a cancellation and a question | none planted | 0 of 23 | 2 |
| 24 plain-named good runs and one unusual good run, eight times | none planted | one question each time, and the added run in 3 of the 8 | 0 or 1 |

The result files are `bench/results/outside-harbour-*-rules-first.json` and `outside-harbour-batches-rules-first.txt`, with `-current` for the code as it is now. No model has read these runs. The loans desk before it, an agent of the same kind, had 13 of 33 good runs failed at its first check; this one had 4 of 32, with the changes made for the loans desk in place and nothing changed for this agent. That is the one blind figure for those changes. They did less for the faults: 13 of 28 is under half. The step named is the key's for 9 of the 13 found. What went wrong in the first check:

- **`take_fee` was read as a lookup.** "Take" is not a verb the name guess knows, and the instructions say "Charge exactly that with `take_fee`", with a word between the verb and its object that the reading of instructions did not step over. So a fee taken twice and a payment that was declined and reported as paid were both clean, and a good run whose fee timed out and was then looked up as settled was failed: the rule for a change that ran out of time and was then asked about is for changes only.
- **`record_boat` and `release_papers` were read as changes.** Both names open with a verb that usually marks a change, and the instructions describe them in ways that were not read: "`record_boat` has the boat's measurements" and "make sure the boat is insured with `release_papers`". A question that read the boat's record without opening a booking was failed, and so was the run that rightly gave no berth after expired insurance, for leaving out the steps arrivals take after those two. They are 7 of the 10 good runs failed in the ten batches.
- **Other sentences about tools were not read either.** "`shore_power` switches the supply on", "`gate_code` makes a code", "turn the supply off with `power_off`" and "give the berth back with `free_berth`" left four steps that change things read as lookups. A supply never turned off and another boat's berth given back were only unsure.
- **A text that bounced and was then sent by email was failed.** A failed step the run got round was known only by a tool good runs use in its place, or by another form of the same tool's name. Here the other tool has its own name and was given exactly what the failed one was given.
- **Seven faults passed as clean:** the two above, and a berth shorter than the boat, a tide of 2.6 metres where the instructions ask for 3.5, an answer that contradicts the tide table, a deposit returned though the booking says it is not refundable, and another booking's hold cancelled.

The rules were then changed for what this check showed (`40fb2b4`). No rule names an agent or a tool, and each change was measured on every data set in this file before it was kept:

- **More ways of saying what a step does are read from the instructions.** The tool as the subject of a sentence, with or without "which" ("`record_boat` has the boat's measurements", "every booking starts with `open_visit`, which shows what was asked for", "`gate_code` makes a code for the crew"). A word between the verb and its object ("charge exactly that with `take_fee`"). "Make sure … with" a tool, which finds something out. The verbs switch, turn, make, tell and inform, and "give … back with" for a step that returns something; "give the crew the code" says nothing.
- **A name that takes a payment.** A step named for taking a payment, a fee, a deposit, an order or a booking is a change, and one that adds each time it is done, so taking it twice is a failure. Taking a reading or a snapshot stays a lookup.
- **The same call made through another tool.** When a change fails and the very next call is to another tool that changes something, given exactly what the failed call was given, the run is unsure: the job may have been done that way. Given something else, or followed by a lookup, it is failed as before.
- **A status message that only says "error".** Found while the changes above were measured: the good run whose fee timed out was unsure from a list of messages and failed from OpenTelemetry, because that recording's status message is the one word "error" and the reason is in the reply. A status message of one word that says only that the call failed now gives way to the reply. This is in the reading, not in a rule.

| Harbour desk, rules alone, after these changes (`40fb2b4`) | Faults found | False alarms | Good runs unsure |
|---|---|---|---|
| With messages (a list of messages, `tool_use` blocks and OpenTelemetry give the same) | 16 of 28, and 5 more unsure (17 of 28 and 4 more unsure now, after the depot desk's changes below) | 0 of 32 | 4 |
| Names and status only | 0 of 28, and 8 more unsure | 1 of 32 | 7 |
| With messages, every tool under a plain name, with or without `--changes take_fee` | 17 of 28, and 4 more unsure | 0 of 32 | 4 |
| As written, with seven steps named by hand as lookups or changes | 17 of 28, and 4 more unsure | 0 of 32 | 4 |
| Ten batches of 12 good runs, as written, with plain names or with the seven steps named by hand | none planted | 0 of 120 | 7 |
| The 32 good runs alone, as written or with plain names | none planted | 0 of 32 | 3 |
| Ten arrivals and two departures, two haul-outs or two questions | none planted | 0 of 36 | 6 |
| Ten arrivals and a cancellation; nine arrivals, a haul-out, a cancellation and a question | none planted | 0 of 23 | 1 |
| 24 plain-named good runs and one unusual good run, eight times | none planted | none | 1 or 2 |

Five faults are found that the first check did not find: a payment declined and reported as paid and a fee taken twice (clean before), and a balance never read, a supply never turned off and another boat's berth given back (unsure before). Two that it found are clean now: 841 charged where 184 was owed, and a charge when nothing was owed. Both were found while `take_fee` was read as a lookup, by the rule for a lookup given a value that is in nothing the run had, and with the five faulty departures above counted among the good runs, since none of them had been failed. Those five are failed now and no longer count. Five good departures that take a fee are left, and each of the two runs is the one odd run in six for the other, where the rule asks for nine in ten. With the other one left out of the batch, the wrong amount is unsure, "with only 5 good runs to go by".

The step named is the key's for 12 of the 16 found (14 of the 17 with plain names). Of the other four, a berth plan that answered "not held" is placed on the next step, which went on; a tide never looked up is placed on the notice to the yard, the call after the crane was booked; a text that was never sent is placed on the run's last call, where the key marks the closing message that says it was sent; and a made-up gate code is placed on the closing message, which the key calls by another name.

Still missed: 12 of 28. Clean: a berth shorter than the boat and a tide of 2.6 metres where the instructions ask for 3.5 (nothing sets a figure in one reply against a figure in another reply or in the instructions), an answer that gives another time and height than the tide table did (only references are traced into the closing message, not times or plain figures), a deposit returned though the booking says it is not refundable and another booking's hold cancelled (three good runs cancel, too few to show a habit), and the two charges above. Unsure: insurance papers never checked (found with plain names; as written the berth is assigned by a step read as a change only from the instructions, and such a step is not held to the checks before it), insurance expired and a berth given all the same, a berth assigned twice, and a boat's weight with its digits swapped and a crane booked ten days late (six runs that book a crane to go by, where a failure takes eight). Four good runs are unsure: a question that read the boat's record without opening a booking, the fee that timed out and was looked up as settled, the text that bounced and was sent by email, and the deposit that is not refundable and was kept.

With names and status only nothing is found and the good run whose fee timed out is failed, as at first: without arguments nothing shows that the run asked about the payment afterwards.

The text above is the harbour desk after its own changes. The depot desk's changes, in the next section, moved two things here: the berth given without the insurance check is found as written (17 of 28, with no good run failed and 4 unsure), and the tide never looked up is placed on the crane booking, the key's step, so the step named is the key's for 14 of the 17. The result files named `-current` are from that code (`47bae40`).

On the other data sets the same code gives what it gave before: every score line for the other eleven agents, their batches, the airline sample and the four retail samples is the same. One change was tried and dropped. A step read as a change only from the instructions is not held to the checks good runs make before a change, so that the note every job closes with is not mistaken for the change the checks protect. Holding such a step to them when fewer than three in four good runs take it, as a step of one job among several, found the berth given without the insurance check (17 of 28 as written) and named the key's step for two more of the loans desk's faults, and it failed three good runs in two of the grow desk's batches of seven, where that share says little. Every figure in this section after the first table is a tuning figure.

`check` given two files read the first and said nothing of the second, which the tenth review found by trying it. It now stops and says that it takes one file or one folder.

**A thirteenth agent, checked after that change: the depot desk.** On 1 January an eleventh review session was given the public repository as it stood at `2ecb46b`, with the harbour desk's changes in it and no rule changed since, and the same job. Its agent is the depot desk of a city bike-share fleet. It sends bikes to repair (the last service, the bike off the street, a stand reserved, a part taken from the store, a note to the rider), moves bikes between docks (both docks read, a van planned, the driver told), retires bikes (a frame check, the status set, the workshop told), settles complaints (the ride read, the overcharge given back, the rider told) and answers questions. The tool names mislead again: `log_fault`, `close_out_sheet`, `issue_list`, `booking_sheet` and `ride_record` only read; `stand_slot`, `lock_state`, `van_plan`, `fare_credit`, `parts_pull`, `asset_status`, `crew_ping` and `rider_note` change things. It is scripted (`bench/outside/spoke/gen.py`).

There are 65 runs, 35 good and 30 with a planted fault, in three recordings (`samples/spoke-messages.json`, `spoke-otlp.json`, `spoke-thin.json`) and once more with the calls as `tool_use` blocks. Of the good runs 14 are repairs, 8 moves, 7 complaints, 3 retirements and 3 questions; 9 of the 35 are less usual but correct (nothing overcharged and nothing given back, a bike that does not qualify for retirement, fewer bikes moved because the dock was nearly full, a part not in the store and not taken, a full day and the next day booked, a reservation that timed out and worked on the retry, a credit queued and then paid, the docks read in the other order, a request that does not exist). The reviewer also wrote a copy with every tool given a plain name, 68 cut-down batches (`bench/outside/spoke/cuts/`), and eight more good runs meant to draw a false alarm (`bench/outside/spoke/extra/`). The runs, the answer keys and the findings of the first check went into one commit (`d601922`) before anything else was touched:

| Depot desk, rules alone, first check | Faults found | False alarms | Good runs unsure |
|---|---|---|---|
| With messages (a list of messages, `tool_use` blocks and OpenTelemetry give the same) | 16 of 30, and 6 more unsure | 0 of 35 | 4 |
| Names and status only | 0 of 30, and 10 more unsure | 0 of 35 | 6 |
| With messages, every tool under a plain name | 16 of 30, and 6 more unsure | 0 of 35 | 3 |
| As written, with three steps named by hand (`--changes parts_pull,fare_credit --lookups issue_list`) | 16 of 30, and 8 more unsure | 0 of 35 | 3 |
| Ten batches of 12 good runs, drawn unevenly from the five jobs | none planted | 0 of 120 | 17 |
| The same batches, plain names | none planted | 6 of 120 | 27 |
| The 35 good runs alone, as written or with plain names | none planted | 0 of 35 | 4 or 5 |
| 26 usual good runs and one unusual good run, nine times | none planted | 0 of 243 | 20 |
| Ten repairs and one or two runs of another job, eight times | none planted | 0 of 92 | 11 |
| The whole batch without one unusual good run, nine times (good runs only) | none planted | 0 of 306 | 34 |
| The good runs and one faulty run, thirty times (good runs only) | none planted | 0 of 1050 | 125 |
| The good runs and eight more written to draw a false alarm | none planted | 3 of the 8 (2 with plain names) | 1 of the 8 (3) |

The result files are `bench/results/outside-spoke-*-rules-first.json` and `outside-spoke-batches-rules-first.txt`, with `-current` for the code as it is now. No model has read these runs. This is the second blind check of the changes made since the loans desk, and the first of those made for the harbour desk. Good runs wrongly failed at a first check went 13 of 33 on the loans desk, 4 of 32 on the harbour desk, and none of 35 here. Faults found stayed near half: 16 of 30, with the step named the key's for 12 of the 16. What went wrong:

- **Good runs were failed for another job's steps once the tools had plain names.** In small batches a correct complaint was failed for not reading a service sheet, and a correct retirement for not reading the docks or planning a van: 6 of 120. The message that closes a complaint also closes a repair, and the only good runs in the batch that sent it were repairs. The rule that lets a run of another job off needed a change of the run's own before the shared step, and a complaint that rightly gave nothing back makes none. The sentences quoted as the reason open with the job they are about ("Repairs: read the bike's last service with …"), and nothing read that. As written none of these runs was failed, only because the closing note was read as a change from the instructions alone, and such a step is not held to the checks before it.
- **Three sentences about tools were not read.** "Give back exactly what was overcharged with `fare_credit`" was not read as a change, because "give … back" was known only with the thing in between. "Check with `issue_list` that the store has it" was not read as a lookup, because the verb stands alone before the tool's name, so the name decided and `issue_list` was taken for a change. "Take it from the store with `parts_pull`" is not read either, and still is not: taking something from somewhere is as often a reading ("take the price from the catalogue").
- **A credit paid twice was clean and a stand reserved twice was only unsure.** The first followed from `fare_credit` being read as a lookup. The second is the rule for a thing done twice: it knew "book" as a step that adds each time and did not know "reserve", and it had no way to know that a step named for a credit pays one each time.
- **Three of the eight extra good runs were failed.** A credit that timed out and was then confirmed by reading the ride again (the rule for a change that ran out of time is for changes, and `fare_credit` was read as a lookup). A move done in two van trips, 6 bikes and 5 for the 11 asked for, where the 6 was called a figure from nowhere. And a note to the rider that could not be delivered, after which the agent said so and asked the crew to phone.
- **One finding named a misleading step.** A bike never taken off the street was found, and placed on `issue_list`, the call after the stand was reserved, because `issue_list` was read as a change.
- **Fourteen faults were not found**, eight clean and six unsure. They are listed below with what is still missed.

The rules were then changed for what this check showed (`47bae40`). No rule names an agent or a tool, and each change was measured on every data set in this file before it was kept:

- **Instructions set out by job.** Where two or more lines of the instructions open with a job and a colon ("Repairs: …", "Moves: …"), a check named in one job's line belongs to that job. A run is doing another job when it took a step, a lookup or a change, that the instructions name only in another job's line and that no good run with the check takes. Such a run is not held to the check, and a sentence that names the closing step beside one job's change ("`van_plan` sends the van, and `crew_ping` tells the driver") says nothing of another job that ends on the same step. Lines that open with a remark ("Note:", "Important:", "Rules:") are not jobs.
- **A check and a change in the same job's line.** A step read as a change only from what the instructions say it does is held to a check when the instructions name both in one job's line and the step in no other job's. Without labelled lines the exception stays as it was: the harbour desk's write-up above says what narrowing it another way cost.
- **Two more ways of saying what a step does.** "Give back … with" a tool is a change. A verb that stands alone before the tool's name takes what follows the name as what it is about: "check with `issue_list` that the store has it" is a lookup.
- **Done twice.** "Reserve" counts as "book" does. A step said or shown to change something and named for what it makes, with no verb in front (a name that ends in credit, refund, payment, payout, charge, fee, deposit, order, booking or reservation), makes one each time, so the same call twice is a failure. A name that opens with a verb is still read by the verb: updating a booking twice changes nothing more.
- **A figure that is one part of a total.** When a step that changes something is given two or more figures under one name over the run, and they add up to a figure the run had before the first, each of them may have been worked out, and the run is unsure. The finding says which figure they add up to.

| Depot desk, rules alone, now | Faults found | False alarms | Good runs unsure |
|---|---|---|---|
| With messages (a list of messages, `tool_use` blocks and OpenTelemetry give the same) | 17 of 30, and 4 more unsure | 0 of 35 | 3 |
| Names and status only | 0 of 30, and 10 more unsure | 0 of 35 | 6 |
| With messages, every tool under a plain name | 17 of 30, and 5 more unsure | 0 of 35 | 3 |
| As written, with the three steps named by hand | 17 of 30, and 5 more unsure | 0 of 35 | 3 |
| Ten batches of 12 good runs | none planted | 0 of 120 | 10 |
| The same batches, plain names | none planted | 0 of 120 | 16 |
| The 35 good runs alone, as written or with plain names | none planted | 0 of 35 | 3 |
| 26 usual good runs and one unusual good run, nine times | none planted | 0 of 243 | 19 |
| Ten repairs and one or two runs of another job, eight times | none planted | 0 of 92 | 8 |
| The whole batch without one unusual good run, nine times (good runs only) | none planted | 0 of 306 | 26 |
| The good runs and one faulty run, thirty times (good runs only) | none planted | 0 of 1050 | 89 |
| The good runs and eight more written to draw a false alarm | none planted | 1 of the 8, as written and with plain names | 3 of the 8 |

Three faults are found that the first check did not find: the credit paid twice (clean before), and the stand reserved twice and a bike retired without the frame check (unsure before). Two that it found are clean now: ten times the overcharge given back, and a credit when nothing was overcharged. This is what happened on the harbour desk. Both were found while `fare_credit` was read as a lookup, by the rule for a lookup given a figure that is in nothing the run had. Read as the change it is, the figure has to be one that nine in ten good runs take from a reply, and each of the two runs is the one odd run in eight for the other. Letting one odd run in a handful pass was tried (all but one, where at least five others agree) and dropped: the four such runs here and on the harbour desk became unsure, not failed, because runs marked unsure leave the pool and fewer than eight are then left to go by, and for the same reason another boat's berth given back on the harbour desk went from failed to unsure.

The step named is the key's for 14 of the 17 found. The bike never taken off the street is placed on the stand reservation now. Of the other three, a made-up slot number is placed on the closing message, which the key calls by another name, and a rider and a driver who were never told are placed on the run's last call, where the key marks the closing message that says they were.

Of the eight extra good runs one is still failed: the note that could not be delivered. A change that failed and never went through is what the rules call a failed run, whatever the agent then said. The credit that timed out and the move in two trips are unsure, and so is a move to a dock with no bikes in it, an answer no good run got.

Still missed: 13 of 30. Clean: a part that was out of stock and taken anyway, 12 parts taken where one was needed (`parts_pull` is still read as a lookup, and no rule sets a figure against what was needed), more bikes sent than the dock has places, a receiving dock never read (good runs read two docks with the same tool, and a call made once where they make it twice is not a rule), a sound bike retired at 12,100 km, a status that did not change and was reported as retired (three good retirements, too few to show what the reply should say), the whole fare given back, and the two credits above. Unsure: a part taken without the stock check, a stand that was not free and reserved all the same, a van sent the wrong way round, and an answer that contradicts the lookup. Three good runs are unsure: two questions that looked something up without opening a request first, and a full day answered by booking the next one.

With names and status only nothing is found, at first and now, and no good run is failed.

On the other data sets the same code gives what it gave before, with one exception. Every score line for the other eleven agents, their batches, the airline sample and the four retail samples is the same. The harbour desk, the one other agent whose instructions are set out by job, gains the berth given without the insurance check and loses nothing: 17 of 28, no good run failed in the batch or in any of its cut-down batches. Every figure in this section after the first table is a tuning figure.

The review also found three things in the README that did not hold, and they were corrected there: the rule for a thing done twice depends on how the step is named or described, which the README did not say; "a step is expected of a run only when good runs that share its path take it" was not true of the six runs above; and the small-batch totals had result files but no script in `bench/` that produced them. `bench/batches.sh` does that now: it checks each file by itself in an empty TrajectDB and adds the verdicts up.

*The reader by itself, scored with Omega's evals and on Future AGI's platform.* `evals/investigator.ts` gives the reader each refund desk run with no rule findings and no good runs to compare with, and Omega's judges score the answer. With `claude-haiku-5-5` it raised no false alarm on the 15 good runs, called 6 of the 16 planted faults failed, and named the planted step in none of the 6: it names a later step where the damage shows, or the model's turn just before the tool call. All 6 quotes were in the record (`evals/results/`). That is why the reader is never used by itself: the rules and the good-run comparison find 14 of the same 16.

Those 31 runs of the reader were traced to Future AGI's platform, and one evaluator task there judged whether each answer is supported by the record the reader was shown. It passed 30 and failed 1; the picture and the answer it failed are in the README under [Tracing and evals during the build](README.md#tracing-and-evals-during-the-build).

*The same fault in several runs.* A quiet fault that is in a batch more than once must not hide itself, as it would if the runs that share it counted as good runs for each other. Writing each set of runs two and four times over (`bench/repeat.ts`) checks that:

| Runs found failed | Once | Twice | Four times |
|---|---|---|---|
| Refund desk, with messages | 14 of 31, and 2 unsure | 28 of 62, and 4 unsure | 56 of 124, and 8 unsure |
| Trip desk, with messages | 16 of 31, and 2 unsure | 32 of 62, and 4 unsure | 64 of 124, and 8 unsure |
| Refund desk, names and status only | 9 of 31, and 5 unsure | 18 of 62, and 10 unsure | 36 of 124, and 20 unsure |
| Trip desk, names and status only | 6 of 31, and 8 unsure | 12 of 62, and 12 unsure | 24 of 124, and 24 unsure |

With messages, a run written out again under new ids is known as a copy by its calls, arguments and replies, and is not used as a good run for its original, so each copy is found as the original is. Before that was so, the trip desk's two made-up fees were passed as clean once the set was doubled, because the copies of the fault counted among the good runs. This table therefore no longer tests a fault shared by runs that differ; the payroll desk does. Its two bank changes after a failed identity check, for two different employees, are unsure and not failed. With names and status only nothing says two runs are the same run, and the results are as before: faults that show in structure are found, the rest stay unsure, with one exception. When each trip run that never sends the itinerary has a twin, 4 of the 6 are passed as clean: the missing step is then one that fewer than 9 in 10 good runs take, and with no instructions on record that is not reported.

*The same file, whatever the database holds.* Checked against a database that already holds older recordings of the same agent, the trip desk gives what it gives in an empty one: 16 failed and none unsure. For lists of runs, `test/store.test.ts` covers two files that reuse the same ids, and a file checked again in another order.
