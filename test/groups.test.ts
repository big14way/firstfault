import assert from "node:assert/strict";
import { test } from "node:test";
import { errorClusters, groupFindings, groupLines, kindOf } from "../src/groups.ts";
import type { TrajectDb } from "../src/trajectdb.ts";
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
  const lines = groupLines(groups, [{ agent: "desk", query: "CLUSTER FAILURES WHERE trace_id IN ('a', 'b')", clusters: [{ label: "policy", steps: 3, runs: 2, tools: "read_refund_policy", sample: "" }] }]);
  assert.match(lines[1]!, /2 runs of desk: read_refund_policy failed and was never made good/);
  assert.match(lines.at(-1)!, /CLUSTER FAILURES/);
});

test("TrajectDB is asked to group the error steps of the failed runs by run id, one query per agent", async () => {
  const asked: string[] = [];
  const db = {
    query: async (sql: string) => {
      asked.push(sql);
      return { columns: [], rows: [{ root_cause_label: "policy / unavailable", count: 3, distinct_traces: 2, top_tools: "read_refund_policy", sample_error: "policy service unavailable" }] };
    }
  } as unknown as TrajectDb;
  const other = { ...finding("z", "search_flights", "retry_loop"), agent: "trips" };
  const clusters = await errorClusters(db, [
    finding("a", "read_refund_policy", "unrecovered_error"),
    finding("b", "read_refund_policy", "unrecovered_error"),
    finding("c", "read_refund_policy", "unrecovered_error", "rules", "CLEAN"),
    other
  ]);
  assert.deepEqual(asked, ["CLUSTER FAILURES WHERE trace_id IN ('a', 'b')", "CLUSTER FAILURES WHERE trace_id IN ('z')"], "only failed runs are named, and never by agent name");
  assert.equal(clusters.length, 2);
  assert.deepEqual(clusters[0]!.clusters[0], { label: "policy / unavailable", steps: 3, runs: 2, tools: "read_refund_policy", sample: "policy service unavailable" });
});
