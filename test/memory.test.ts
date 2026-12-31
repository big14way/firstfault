import assert from "node:assert/strict";
import { test } from "node:test";
import { decide } from "../src/check.ts";
import { applyMemory, type ConfirmedPattern } from "../src/memory.ts";
import { faultKey } from "../src/promote.ts";
import { ReferencePool } from "../src/reference.ts";
import { structuralSignals } from "../src/signals.ts";
import { run } from "./helpers.ts";

const pool = new ReferencePool(["g1", "g2", "g3", "g4", "g5", "g6"].map((id) => run(id, ["lookup_order", "read_policy", "issue_refund"])));
// Reading the order twice is only a soft signal on its own.
const twice = () => run("x", ["lookup_order", "lookup_order", "read_policy", "issue_refund"]);
const confirmed: ConfirmedPattern[] = [{ agent: "desk", rule: "repeated_action:more than once", step: "lookup_order", runIds: ["earlier-1", "earlier-2"] }];

test("without a confirmed fault a soft signal stays unsure", () => {
  const r = twice();
  const signals = applyMemory(r, structuralSignals(r, pool.statsWithout(r.id)), []);
  assert.equal(decide(r, signals).verdict, "UNSURE");
});

test("a fault an engineer confirmed before turns the same soft signal into a finding", () => {
  const r = twice();
  const signals = applyMemory(r, structuralSignals(r, pool.statsWithout(r.id)), confirmed);
  const decision = decide(r, signals);
  assert.equal(decision.verdict, "FAILED");
  assert.equal(decision.firstWrongStep?.position, 2);
  assert.deepEqual(signals.find((signal) => signal.rule === "repeated_action")?.confirmedBefore, { times: 2, firstRunId: "earlier-1" });
});

test("memory from another agent, or from this same run, changes nothing", () => {
  const r = twice();
  const base = structuralSignals(r, pool.statsWithout(r.id));
  const otherAgent = applyMemory(r, base, [{ ...confirmed[0]!, agent: "billing" }]);
  const itself = applyMemory(r, base, [{ ...confirmed[0]!, runIds: ["x"] }]);
  assert.equal(decide(r, otherAgent).verdict, "UNSURE");
  assert.equal(decide(r, itself).verdict, "UNSURE");
});

test("a confirmed fault is matched on what it was about: a notice sent twice as it was says nothing about two different notices", () => {
  const notices = new ReferencePool(["g1", "g2", "g3", "g4", "g5", "g6"].map((id) => run(id, ["find_sample", "record_result", "notify_clinician"])));
  const sentTwice = run("bad", ["find_sample", "record_result", "notify_clinician", "notify_clinician"]);
  sentTwice.steps[2]!.args = sentTwice.steps[3]!.args = '{"to":"dr.lee","text":"Glucose 86"}';
  const found = structuralSignals(sentTwice, notices.statsWithout(sentTwice.id)).find((signal) => signal.rule === "repeated_action")!;
  assert.equal(found.strength, "hard");
  assert.equal(faultKey(found), "repeated_action:same arguments");
  const remembered: ConfirmedPattern[] = [{ agent: "desk", rule: faultKey(found), step: "notify_clinician", runIds: ["bad"] }];

  // Two clinicians, two notices: only a habit broken, and the confirmed fault is another one.
  const twoPeople = run("good", ["find_sample", "record_result", "notify_clinician", "notify_clinician"]);
  twoPeople.steps[2]!.args = '{"to":"dr.lee","text":"Glucose 86"}';
  twoPeople.steps[3]!.args = '{"to":"dr.okoro","text":"Glucose 86"}';
  const signals = applyMemory(twoPeople, structuralSignals(twoPeople, notices.statsWithout(twoPeople.id)), remembered);
  assert.equal(signals.find((signal) => signal.rule === "repeated_action")?.confirmedBefore, undefined);
  assert.equal(decide(twoPeople, signals).verdict, "UNSURE");
});

test("a skipped check, once confirmed, is remembered for that check and not for another one before the same step", () => {
  const r = run("x", ["lookup_order", "issue_refund"]);
  const base = structuralSignals(r, pool.statsWithout(r.id));
  assert.deepEqual(base.map((signal) => faultKey(signal)), ["prerequisite_skipped:without read_policy"]);
  const same = applyMemory(r, base, [{ agent: "desk", rule: "prerequisite_skipped:without read_policy", step: "issue_refund", runIds: ["earlier"] }]);
  const other = applyMemory(r, base, [{ agent: "desk", rule: "prerequisite_skipped:without lookup_order", step: "issue_refund", runIds: ["earlier"] }]);
  assert.equal(decide(r, same).verdict, "FAILED");
  assert.equal(decide(r, other).verdict, "UNSURE");
});
