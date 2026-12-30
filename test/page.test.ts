import assert from "node:assert/strict";
import { test } from "node:test";
import { assemble, stepView } from "../src/page.ts";
import type { Finding } from "../src/types.ts";
import { run } from "./helpers.ts";

const finding = (runId: string, verdict: Finding["verdict"], goodRunId: string | null): Finding => ({
  runId,
  agent: "desk",
  verdict,
  firstWrongStep: null,
  cause: "",
  signals: [],
  split: goodRunId === null ? null : { goodRunId, position: 2, poolSize: 1, rows: [], query: "" },
  stepCount: 2,
  decidedBy: "rules",
  evidence: [],
  surfacedAt: null,
  confidence: null
});

test("the page lists failed runs first and carries the good run each was compared with", () => {
  const good = run("good", ["lookup_order", "read_refund_policy", "issue_refund"]);
  const bad = run("bad", ["lookup_order", "issue_refund"]);
  const data = assemble([finding("good", "CLEAN", null), finding("bad", "FAILED", "good")], [good, bad], { source: "test", trajectdb: "http://x", readBy: "rules only", generatedAt: "now" });
  assert.deepEqual(data.runs.map((view) => view.finding.runId), ["bad", "good"]);
  assert.deepEqual(data.counts, { runs: 2, failed: 1, unsure: 0, clean: 1 });
  assert.equal(data.runs[0]!.good?.runId, "good");
  assert.equal(data.runs[0]!.good?.steps.length, 3);
  assert.equal(data.runs[1]!.good, null);
  assert.match(data.runs[0]!.stepsQuery, /trace_id = 'bad'/);
});

test("a long recorded field is shortened for the page and marked", () => {
  const r = run("x", ["lookup_order"], { rich: true });
  r.steps[0]!.result = "a".repeat(5000);
  const view = stepView(r.steps[0]!);
  assert.equal(view.cut, true);
  assert.ok(view.result.length < 1300);
});
