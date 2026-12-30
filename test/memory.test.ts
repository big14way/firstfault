import assert from "node:assert/strict";
import { test } from "node:test";
import { decide } from "../src/check.ts";
import { applyMemory, type ConfirmedPattern } from "../src/memory.ts";
import { ReferencePool } from "../src/reference.ts";
import { structuralSignals } from "../src/signals.ts";
import { run } from "./helpers.ts";

const pool = new ReferencePool(["g1", "g2", "g3", "g4", "g5", "g6"].map((id) => run(id, ["lookup_order", "read_policy", "issue_refund"])));
// Reading the order twice is only a soft signal on its own.
const twice = () => run("x", ["lookup_order", "lookup_order", "read_policy", "issue_refund"]);
const confirmed: ConfirmedPattern[] = [{ agent: "desk", rule: "repeated_action", step: "lookup_order", runIds: ["earlier-1", "earlier-2"] }];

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
