import assert from "node:assert/strict";
import { test } from "node:test";
import { modelUseLine, terminalReport } from "../src/report.ts";
import type { Finding } from "../src/types.ts";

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
