import assert from "node:assert/strict";
import { test } from "node:test";
import { groupFindings, groupLines, kindOf } from "../src/groups.ts";
import type { Finding } from "../src/types.ts";

const finding = (runId: string, step: string | null, rule: string, decidedBy = "rules", verdict: Finding["verdict"] = "FAILED"): Finding => ({
  runId,
  agent: "desk",
  verdict,
  firstWrongStep: step === null ? null : { position: 2, recordedIndex: null, spanId: "s", name: step, actor: "desk" },
  cause: "",
  signals: [{ rule, position: 2, strength: "hard", summary: "", evidence: [], query: "" }],
  split: null,
  stepCount: 3,
  decidedBy,
  evidence: [],
  surfacedAt: null,
  confidence: null
});

test("failed runs with the same first wrong step and reason form a group", () => {
  const groups = groupFindings([
    finding("a", "read_refund_policy", "unrecovered_error"),
    finding("b", "read_refund_policy", "unrecovered_error"),
    finding("c", "issue_refund", "prerequisite_skipped"),
    finding("d", "read_refund_policy", "unrecovered_error", "rules", "UNSURE"),
    finding("e", "read_refund_policy", "unrecovered_error", "google:model")
  ]);
  assert.equal(groups.length, 1, "single runs, unsure runs and a different reason are left out");
  assert.deepEqual(groups[0]!.runIds, ["a", "b"]);
  assert.equal(kindOf(finding("e", "x", "step_error", "google:model")), "content");
  const lines = groupLines(groups, [{ agent: "desk", query: "CLUSTER FAILURES WHERE agent_name = 'desk'", clusters: [{ label: "policy", steps: 3, runs: 2, tools: "read_refund_policy", sample: "" }] }]);
  assert.match(lines[1]!, /2 runs of desk: read_refund_policy failed and was never made good/);
  assert.match(lines.at(-1)!, /CLUSTER FAILURES/);
});
