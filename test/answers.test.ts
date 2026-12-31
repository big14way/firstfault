import assert from "node:assert/strict";
import { test } from "node:test";
import { parseAnswers, scoreAgainst, scoreLines, type Scored } from "../src/answers.ts";

const at = (position: number, recordedIndex: number | null = null, spanId = "s", name = "tool") => ({ position, recordedIndex, spanId, name });
const findings: Scored[] = [
  { runId: "run-a", verdict: "FAILED", firstWrongStep: at(3, null, "span-3", "issue_refund") },
  { runId: "run-b", verdict: "FAILED", firstWrongStep: at(5, null, "span-5", "lookup_order") },
  { runId: "run-c", verdict: "UNSURE", firstWrongStep: at(2) },
  { runId: "run-d", verdict: "CLEAN", firstWrongStep: null },
  { runId: "run-e", verdict: "FAILED", firstWrongStep: at(1) },
  { runId: "run-f", verdict: "CLEAN", firstWrongStep: null }
];
// a and b and c and d failed; e and f are healthy.

test("an answer key is read as a list, as an object keyed by run id, as lines and as a table", () => {
  const list = parseAnswers(JSON.stringify([{ run_id: "run-a", failed: true, failure_step: 3 }, { run_id: "run-e", failed: false, failure_step: null }]));
  assert.deepEqual(list, [
    { runId: "run-a", failed: true, step: 3, spanId: null, stepName: null },
    { runId: "run-e", failed: false, step: null, spanId: null, stepName: null }
  ]);
  const keyed = parseAnswers(JSON.stringify({ answers: { "run-a": { label: "fail", first_wrong_step: 3 }, "run-e": "pass", "run-b": 5, "run-f": null } }));
  assert.deepEqual(keyed.map((answer) => [answer.runId, answer.failed, answer.step]), [["run-a", true, 3], ["run-e", false, null], ["run-b", true, 5], ["run-f", false, null]]);
  const lines = parseAnswers('{"traceId":"run-a","mistake_step":2}\n{"traceId":"run-e","mistake_step":null}\n');
  assert.deepEqual(lines.map((answer) => [answer.runId, answer.failed, answer.step]), [["run-a", true, 2], ["run-e", false, null]]);
  const table = parseAnswers('Trace ID,Outcome,First Failure Step,Note\nrun-a,FAILURE,3,"refund, twice"\nrun-e,SUCCESS,,\nrun-f,no failure,,\n');
  assert.deepEqual(table.map((answer) => [answer.runId, answer.failed, answer.step]), [["run-a", true, 3], ["run-e", false, null], ["run-f", false, null]]);
});

test("a key that says passed is turned round, and one that says nothing readable is left undecided", () => {
  const answers = parseAnswers(JSON.stringify([{ id: "run-a", passed: false }, { id: "run-e", success: 1 }, { id: "run-f", comment: "see notes" }]));
  assert.deepEqual(answers.map((answer) => answer.failed), [true, false, null]);
  assert.throws(() => parseAnswers(JSON.stringify([{ comment: "no id here" }])), /No answers recognised/);
});

test("the score counts found failures, misses, false alarms and right steps", () => {
  const key = parseAnswers(JSON.stringify([
    { run_id: "run-a", failed: true, failure_step: 3 },
    { run_id: "run-b", failed: true, failure_step: 6 },
    { run_id: "run-c", failed: true, failure_step: 2 },
    { run_id: "run-d", failed: true },
    { run_id: "run-e", failed: false },
    { run_id: "run-f", failed: false },
    { run_id: "run-z", failed: true }
  ]));
  const score = scoreAgainst(findings, key);
  assert.equal(score.matched, 6);
  assert.deepEqual(score.answersWithoutRun, ["run-z"]);
  assert.equal(score.failures, 4);
  assert.equal(score.found, 2);
  assert.equal(score.foundCountingUnsure, 3);
  assert.deepEqual(score.missed, ["run-c", "run-d"]);
  assert.deepEqual(score.falseAlarms, ["run-e"]);
  assert.equal(score.stepsMarked, 2);
  assert.equal(score.rightStep, 1);
  assert.equal(score.withinOneStep, 2);
  assert.equal(score.stepsMatched, "counting from 1");
  assert.ok(scoreLines(score).includes("Failures found: 2 of 4 (3 if the runs marked unsure are counted)."));
  assert.ok(scoreLines(score).includes("False alarms: 1 of 2 healthy runs."));
});

test("steps are matched the way that agrees most: from 0, by span id, or by name", () => {
  const fromZero = scoreAgainst(findings, parseAnswers(JSON.stringify({ "run-a": 2, "run-b": 4 })));
  assert.equal(fromZero.stepsMatched, "counting from 0");
  assert.equal(fromZero.rightStep, 2);
  const bySpan = scoreAgainst(findings, parseAnswers(JSON.stringify([{ id: "run-a", failure_span_id: "span-3" }, { id: "run-b", failure_span_id: "span-9" }])));
  assert.equal(bySpan.stepsMatched, "by span id");
  assert.equal(bySpan.rightStep, 1);
  const byName = scoreAgainst(findings, parseAnswers(JSON.stringify([{ id: "run-a", failed: true, failure_tool: "issue_refund" }])));
  assert.equal(byName.stepsMatched, "by step name");
  assert.equal(byName.rightStep, 1);
});

test("run ids are matched without case and without a file ending", () => {
  const score = scoreAgainst(findings, parseAnswers(JSON.stringify([{ file: "RUN-A.json", failed: true }, { file: "run-e.jsonl", failed: false }])));
  assert.equal(score.matched, 2);
  assert.equal(score.found, 1);
  assert.deepEqual(score.falseAlarms, ["run-e"]);
});

test("an answer names a run by the id its file gave it, also when the run was stored in another spelling", () => {
  const findings: Scored[] = [
    { runId: "case-01", sourceId: "case/01", verdict: "FAILED", firstWrongStep: null },
    { runId: "case-02", sourceId: "case/02", verdict: "CLEAN", firstWrongStep: null }
  ];
  const score = scoreAgainst(findings, parseAnswers(JSON.stringify([{ run_id: "case/01", failed: true }, { run_id: "case/02", failed: false }])));
  assert.equal(score.matched, 2);
  assert.equal(score.found, 1);
  assert.deepEqual(score.falseAlarms, []);
});

test("one answer can cover several recordings of a run, each with an id of its own", () => {
  const key = { runs: [
    { scenario: "good-1", failed: false, thin: { runId: "a1", firstWrongStep: null, steps: ["x"] }, rich: { runId: "b1", firstWrongStep: null } },
    { scenario: "bad-1", failed: true, thin: { runId: "a2", firstWrongStep: 3 }, rich: { runId: "b2", firstWrongStep: 5 } }
  ] };
  const answers = parseAnswers(JSON.stringify(key));
  assert.deepEqual(answers.map((answer) => [answer.runId, answer.failed, answer.step]), [["a1", false, null], ["b1", false, null], ["a2", true, 3], ["b2", true, 5]]);
});
