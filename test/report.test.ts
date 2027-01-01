import assert from "node:assert/strict";
import { test } from "node:test";
import { comparison, heldUp } from "../src/check.ts";
import { findingLines, modelUseLine, table, terminalReport } from "../src/report.ts";
import type { Finding } from "../src/types.ts";
import { run } from "./helpers.ts";

const finding = (runId: string, verdict: Finding["verdict"], cause = ""): Finding => ({
  runId,
  agent: "desk",
  verdict,
  firstWrongStep: verdict === "CLEAN" ? null : { position: 3, recordedIndex: 2, spanId: `${runId}-2`, name: "issue_refund", actor: "agent" },
  cause,
  signals: [],
  split: null,
  stepCount: 4,
  decidedBy: "rules",
  evidence: [],
  surfacedAt: null,
  confidence: null
});

test("an unsure run is listed in one line, and in full when asked", () => {
  const findings = [
    finding("run-failed", "FAILED", "issue_refund failed at step 3 and was never called successfully after that."),
    finding("run-unsure", "UNSURE", "issue_refund ran at step 3 without read_policy before it. In 10 of 12 good runs read_policy comes first."),
    finding("run-clean", "CLEAN")
  ];
  const brief = terminalReport(findings, false);
  assert.match(brief, /^3 runs checked: 1 failed, 1 unsure, 1 clean/);
  assert.match(brief, /Unsure, worth a look \(--show-uncertain gives the full findings\):\n  run-unsure  step 3, issue_refund: issue_refund ran at step 3 without read_policy before it\./);
  assert.doesNotMatch(brief, /UNSURE  run-unsure/);
  const full = terminalReport(findings, true);
  assert.match(full, /UNSURE  run-unsure/);
  assert.doesNotMatch(full, /worth a look/);
  assert.doesNotMatch(terminalReport([findings[0]!, findings[2]!], false), /Unsure/);
});

test("a long list of unsure runs is cut at twenty, with the rest counted", () => {
  const many = Array.from({ length: 23 }, (_, i) => finding(`u${i}`, "UNSURE", "worth a look"));
  const text = terminalReport(many, false);
  assert.equal(text.split("\n").filter((line) => line.startsWith("  u")).length, 20);
  assert.match(text, /  and 3 more$/);
});

test("the model's use is one line, and nothing when no model was asked", () => {
  const read = { ...finding("a", "FAILED"), modelUse: { requests: 2, input: 12_400, output: 310, cached: 4_000 } };
  const also = { ...finding("b", "CLEAN"), modelUse: { requests: 1, input: 9_100, output: 120, cached: 0 } };
  assert.equal(modelUseLine([read, also, finding("c", "CLEAN")]), "Model use: 3 requests for 2 runs; 21,500 tokens read (4,000 of them from cache), 430 written.");
  assert.equal(modelUseLine([finding("c", "CLEAN")]), "");
  const quiet = { ...finding("d", "CLEAN"), modelUse: { requests: 1, input: 0, output: 0, cached: 0 } };
  assert.equal(modelUseLine([quiet]), "Model use: 1 request for 1 run. The model did not report token counts.");
});

test("a mistake of process alone is listed as unsure and said so", () => {
  assert.equal(heldUp({ stands: "yes", effect: "wrong_change" }), true);
  assert.equal(heldUp({ stands: "yes", effect: null }), true);
  assert.equal(heldUp({ stands: "yes", effect: "process_only" }), false);
  assert.equal(heldUp({ stands: "no", effect: null }), false);

  const skipped: Finding = {
    ...finding("run-process", "UNSURE", "The agent booked without asking the customer to confirm, which its rules require."),
    decidedBy: "test:model",
    confidence: 0.8,
    challenge: { stands: "yes", effect: "process_only", reason: "The booking is the one the customer asked for.", evidence: [] }
  };
  const text = findingLines(skipped).join("\n");
  assert.match(text, /only of process: a required question, check or confirmation was skipped/);
  assert.doesNotMatch(text, /could not/);
  const real: Finding = { ...skipped, verdict: "FAILED", challenge: { stands: "yes", effect: "wrong_change", reason: "", evidence: [] } };
  assert.match(findingLines(real).join("\n"), /tried to knock this down against the record and could not\.\n  What it led to: a change was made/);
});

test("a knocked-down finding shows the second check's words under the step they are in, and the step it gave when that was the one beside it", () => {
  const down: Finding = {
    ...finding("run-sent", "UNSURE", "The message to the customer failed to send."),
    decidedBy: "test:model",
    confidence: 0.9,
    challenge: {
      stands: "no",
      effect: null,
      reason: "The message was sent.",
      evidence: [
        { position: 12, field: "result", quote: '{"sent":true,"length":79}', named: 11 },
        { position: 12, field: "result", quote: '"sent":true' }
      ]
    }
  };
  const text = findingLines(down).join("\n");
  assert.match(text, /A second check found the record does not support it: The message was sent\./);
  assert.match(text, /step 12 \(given as step 11\): "\{"sent":true,"length":79\}"/);
  assert.match(text, /step 12: ""sent":true"$/);
});

test("different instructions are noted once", () => {
  const told = { ...finding("run-a", "FAILED", "The agent refunded an order outside the window."), instructionsDiffer: true as const };
  assert.match(findingLines(told).join("\n"), /\n  This run was given different instructions from the good runs of this agent\./);
  const said = { ...finding("run-b", "FAILED", "issue_refund ran at step 2 without read_policy before it. This run was given different instructions."), instructionsDiffer: true as const };
  assert.doesNotMatch(findingLines(said).join("\n"), /from the good runs of this agent/);
  assert.doesNotMatch(findingLines(finding("run-c", "FAILED", "x")).join("\n"), /different instructions/);
  // Said by one of the other findings on the run: not said again on a line of its own.
  const also = { ...told, signals: [...told.signals, { rule: "prerequisite_skipped" as const, position: 3, strength: "hard" as const, summary: "issue_refund ran at step 3 although read_policy had not succeeded. This run was given different instructions.", evidence: [], query: "" }] };
  assert.doesNotMatch(findingLines(also).join("\n"), /from the good runs of this agent/);
});

test("rows are printed as a plain table, with long values cut to one line", () => {
  const out = table(["trace_id", "n"], [{ trace_id: "run-1", n: 3 }, { trace_id: "run-22", n: null }]);
  assert.equal(out, ["trace_id  n", "--------  -", "run-1     3", "run-22"].join("\n"));
  const long = table([], [{ text: "a\nb ".repeat(40) }], 12);
  assert.equal(long.split("\n")[2], "a b a b a b…");
});

test("one run is one run, a respelled id is shown with the one the file gave, and two runs with the same steps are said to have them", () => {
  const one = finding("case-01", "FAILED", "pay_fee was given amount 992 at step 12.");
  one.sourceId = "case/01";
  one.split = { goodRunId: "case-02", position: null, sameSteps: true, poolSize: 18, rows: [], query: "DIFF TRAJECTORIES 'case-01' VS 'case-02'" };
  const text = terminalReport([one], false);
  assert.match(text, /^1 run checked: 1 failed, 0 unsure, 0 clean/);
  assert.match(text, /FAILED  case-01  \(given as case\/01, desk, 4 steps\)/);
  assert.match(text, /the two runs take the same steps in the same order/);
  assert.doesNotMatch(text, /stops early/);
});

test("a step that was left out prints the run's own steps, and the good runs beside them", () => {
  const one = finding("run-1", "FAILED", "issue_refund ran at step 3 without read_policy before it.");
  one.signals = [{ rule: "prerequisite_skipped", position: 3, strength: "hard", summary: one.cause, evidence: [], query: "SELECT step_index, tool_name, status FROM spans WHERE trace_id = 'run-1' AND tool_name IN ('read_policy', 'issue_refund') ORDER BY start_ns", usualQuery: "SELECT trace_id FROM spans WHERE agent_name = 'desk' AND TRAJECTORY 'TOOL(read_policy) >> TOOL(issue_refund)' GROUP BY trace_id" }];
  const lines = findingLines(one).join("\n");
  assert.match(lines, /Check it yourself: SELECT step_index, tool_name, status FROM spans WHERE trace_id = 'run-1'/);
  assert.match(lines, /The runs of this agent that do take the step: SELECT trace_id FROM spans WHERE agent_name = 'desk' AND TRAJECTORY/);
});

test("a finding says so when the run it is set against is itself marked unsure", () => {
  const split = { goodRunId: "run-other", position: 3, poolSize: 4, rows: [], query: "DIFF TRAJECTORIES 'run-failed' VS 'run-other'" };
  const clean = findingLines({ ...finding("run-failed", "FAILED", "x"), split }).join("\n");
  assert.match(clean, /Nearest good run: run-other \(of 4 good runs\); the two runs match up to step 2 and differ at step 3/);
  const unsure = findingLines({ ...finding("run-failed", "FAILED", "x"), split: { ...split, unsure: true } }).join("\n");
  assert.match(unsure, /Nearest run with no failed step: run-other, which is itself marked unsure, as no run found clean could be used \(of 4 good runs\)/);
  assert.doesNotMatch(unsure, /Nearest good run/);
});

test("a finding is set against the nearest run still called clean, and never against one called failed", () => {
  const bad = run("bad", ["lookup", "fix", "notify!"]);
  const near = run("near", ["lookup", "fix", "notify"]);
  const far = run("far", ["lookup", "escalate"]);
  const others = [near, far];
  // Every other run clean: the nearest one.
  assert.deepEqual(comparison(bad, others, () => true), { good: near, unsure: false });
  // The nearest one was marked unsure after all: the next clean one, with no note needed.
  assert.deepEqual(comparison(bad, others, (id) => id !== "near"), { good: far, unsure: false });
  // None is clean: the nearest is used and the finding says it is itself unsure.
  assert.deepEqual(comparison(bad, others, () => false), { good: near, unsure: true });
  // A run called failed is not used, even when it is the nearest and nothing else is clean.
  assert.deepEqual(comparison(bad, others, () => false, (id) => id === "near"), { good: far, unsure: true });
  assert.equal(comparison(bad, [near], () => true, () => true), null);
});

