import assert from "node:assert/strict";
import { test } from "node:test";
import { decide } from "../src/check.ts";
import { ReferencePool } from "../src/reference.ts";
import { structuralSignals } from "../src/signals.ts";
import { run } from "./helpers.ts";

const good = (id: string) => run(id, ["lookup_order", "read_policy", "issue_refund"]);
const pool = new ReferencePool(["g1", "g2", "g3", "g4", "g5", "g6"].map(good));

test("a clean run gives no signal", () => {
  const r = good("x");
  assert.deepEqual(structuralSignals(r, pool.statsWithout(r.id)), []);
  assert.equal(decide(r, []).verdict, "CLEAN");
});

test("a tool error that is retried successfully is not a failure", () => {
  const r = run("x", ["lookup_order!", "lookup_order", "read_policy", "issue_refund"]);
  assert.deepEqual(structuralSignals(r, pool.statsWithout(r.id)), []);
});

test("a tool that fails and never works again is found at its first failing call", () => {
  const r = run("x", ["lookup_order", "read_policy!", "issue_refund"]);
  const signals = structuralSignals(r, null);
  assert.equal(signals[0]?.rule, "unrecovered_error");
  assert.equal(signals[0]?.position, 2);
  assert.equal(decide(r, signals).verdict, "FAILED");
});

test("three failing calls in a row are reported as a loop from the first one", () => {
  const r = run("x", ["lookup_order!", "lookup_order!", "read_policy", "lookup_order!"]);
  const signals = structuralSignals(r, null);
  assert.equal(signals[0]?.rule, "retry_loop");
  assert.equal(signals[0]?.position, 1);
  assert.equal(signals[0]?.evidence.length, 3);
});

test("an early failure that recovered does not hide a later one", () => {
  const r = run("x", ["lookup_order!", "lookup_order", "read_policy", "lookup_order!"]);
  const signals = structuralSignals(r, null);
  assert.equal(signals.length, 1);
  assert.equal(signals[0]?.position, 4);
});

test("an action taken without the check good runs always make first is found at the action", () => {
  const r = run("x", ["lookup_order", "issue_refund"]);
  const signals = structuralSignals(r, pool.statsWithout(r.id));
  const skipped = signals.find((signal) => signal.rule === "prerequisite_skipped");
  assert.equal(skipped?.position, 2);
  assert.equal(skipped?.strength, "hard");
  assert.match(skipped?.summary ?? "", /6 of 6 good runs read_policy comes first/);
});

test("with fewer than five good runs a skipped check only makes the run unsure", () => {
  const small = new ReferencePool(["g1", "g2", "g3"].map(good));
  const r = run("x", ["lookup_order", "issue_refund"]);
  const signals = structuralSignals(r, small.statsWithout(r.id));
  assert.equal(decide(r, signals).verdict, "UNSURE");
});

test("a run is never compared with itself", () => {
  const odd = run("odd", ["lookup_order", "issue_refund"]);
  const withOdd = new ReferencePool([...["g1", "g2", "g3", "g4", "g5", "g6"].map(good), odd]);
  const signals = structuralSignals(odd, withOdd.statsWithout("odd"));
  assert.ok(signals.some((signal) => signal.rule === "prerequisite_skipped"));
});

test("a run that says it succeeded while a tool never recovered is called out", () => {
  const r = run("x", ["lookup_order!", "read_policy"], { declared: "succeeded" });
  const decision = decide(r, structuralSignals(r, null));
  assert.equal(decision.verdict, "FAILED");
  assert.match(decision.cause, /still reported success/);
});

test("the same call with the same answer four times is a loop", () => {
  const r = run("x", ["get_status", "get_status", "get_status", "get_status"]);
  for (const step of r.steps) {
    step.args = '{"id":"7"}';
    step.result = '{"state":"pending"}';
  }
  const signals = structuralSignals(r, null);
  assert.equal(signals[0]?.rule, "no_progress_loop");
  assert.equal(signals[0]?.strength, "hard");
});

test("an action good runs take once, taken twice, is found at the second call", () => {
  const r = run("x", ["lookup_order", "read_policy", "issue_refund", "issue_refund"]);
  const signals = structuralSignals(r, pool.statsWithout(r.id));
  const repeated = signals.find((signal) => signal.rule === "repeated_action");
  assert.equal(repeated?.position, 4);
  assert.equal(repeated?.strength, "hard");
});

test("reading something twice only makes a run unsure", () => {
  const r = run("x", ["lookup_order", "lookup_order", "read_policy", "issue_refund"]);
  const signals = structuralSignals(r, pool.statsWithout(r.id));
  assert.equal(decide(r, signals).verdict, "UNSURE");
});

test("two calls issued in the same turn are not told off for their order", () => {
  // lookup_order failed and read_policy ran alongside it; lookup_order then worked.
  const r = run("x", ["lookup_order!", "+read_policy", "lookup_order", "issue_refund"]);
  const signals = structuralSignals(r, pool.statsWithout(r.id));
  assert.deepEqual(signals.filter((signal) => signal.strength === "hard"), []);
  assert.equal(decide(r, signals).verdict, "CLEAN");
});

test("an action after a failed check in an earlier turn is still caught", () => {
  const r = run("x", ["lookup_order", "read_policy!", "issue_refund"]);
  const signals = structuralSignals(r, pool.statsWithout(r.id));
  assert.equal(decide(r, signals).firstWrongStep?.position, 2);
});

test("one bad run in the pool does not hide a repeated action", () => {
  const mixed = new ReferencePool([
    ...["g1", "g2", "g3", "g4", "g5", "g6", "g7", "g8", "g9", "g10", "g11"].map(good),
    run("twice", ["lookup_order", "read_policy", "issue_refund", "issue_refund"])
  ]);
  const r = run("x", ["lookup_order", "read_policy", "issue_refund", "issue_refund"]);
  const repeated = structuralSignals(r, mixed.statsWithout(r.id)).find((signal) => signal.rule === "repeated_action");
  assert.equal(repeated?.position, 4);
});
