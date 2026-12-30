import assert from "node:assert/strict";
import { test } from "node:test";
import { decide } from "../src/check.ts";
import { planPromotion, SCORE_NAME } from "../src/promote.ts";
import { ReferencePool } from "../src/reference.ts";
import { structuralSignals } from "../src/signals.ts";
import type { Finding, Run } from "../src/types.ts";
import { run } from "./helpers.ts";

const pool = new ReferencePool(["g1", "g2", "g3", "g4", "g5", "g6"].map((id) => run(id, ["lookup_order", "read_policy", "issue_refund"])));

const findingFor = (r: Run): Finding => {
  const signals = structuralSignals(r, pool.statsWithout(r.id));
  return { runId: r.id, agent: r.agent, ...decide(r, signals), signals, split: null, stepCount: r.steps.length, decidedBy: "rules", evidence: [], surfacedAt: null, confidence: null };
};

test("only failed runs with a located step are promoted", () => {
  const failed = findingFor(run("bad", ["lookup_order!", "lookup_order!", "lookup_order!"]));
  const clean = findingFor(run("fine", ["lookup_order", "read_policy", "issue_refund"]));
  const plan = planPromotion([failed, clean], "regressions");
  assert.deepEqual(plan.runIds, ["bad"]);
  assert.equal(plan.scores.length, 1);
  assert.equal(plan.scores[0]!["name"], SCORE_NAME);
  assert.equal(plan.scores[0]!["value_num"], 1);
  assert.equal(plan.scores[0]!["span_id"], failed.firstWrongStep!.spanId);
  assert.equal(plan.statement, "PROMOTE TO DATASET 'regressions' FROM TRACES WHERE trace_id IN ('bad')");
});

test("promoting the same run twice reuses one score id", () => {
  const failed = findingFor(run("bad", ["lookup_order!", "lookup_order!", "lookup_order!"]));
  const first = planPromotion([failed], "regressions").scores[0]!["idempotency_key"];
  const second = planPromotion([failed], "regressions").scores[0]!["idempotency_key"];
  assert.equal(first, second);
});

test("a run id with a quote in it cannot break the statement", () => {
  const failed = findingFor(run("it's", ["lookup_order!", "lookup_order!", "lookup_order!"]));
  assert.match(planPromotion([failed], "d").statement, /IN \('it''s'\)$/);
});
