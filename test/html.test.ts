import assert from "node:assert/strict";
import { test } from "node:test";
import { reportPage } from "../src/html.ts";
import { assemble } from "../src/page.ts";
import type { Finding } from "../src/types.ts";
import { run } from "./helpers.ts";

const finding: Finding = {
  runId: "bad",
  agent: "desk",
  verdict: "FAILED",
  firstWrongStep: { position: 1, recordedIndex: null, spanId: "s1", name: "lookup_order", actor: "desk" },
  cause: "lookup_order failed and was never retried.",
  signals: [],
  split: null,
  stepCount: 1,
  decidedBy: "rules",
  evidence: [{ position: 1, field: "error", quote: "timeout" }],
  surfacedAt: null,
  confidence: null
};

const page = (text: string): string => {
  const r = run("bad", ["lookup_order"], { rich: true });
  r.steps[0]!.result = text;
  return reportPage(assemble([finding], [r], { source: "test <b>", trajectdb: "http://x", readBy: "rules only", generatedAt: "now" }));
};

test("recorded text cannot close the page's script tag or add markup", () => {
  const html = page('</script><script>alert(1)</script><img src=x onerror=alert(2)>');
  assert.equal(html.match(/<script/g)?.length, 2, "only the data block and the page script");
  assert.equal(html.match(/<\/script>/g)?.length, 2);
  assert.ok(!html.includes("<img src=x"));
  assert.ok(html.includes("test &lt;b&gt;"));
});

test("the data block reads back as the same data, and the page script compiles", () => {
  const html = page("line one\u2028line two");
  const data = /<script type="application\/json" id="data">([\s\S]*?)<\/script>/.exec(html)![1]!;
  const parsed = JSON.parse(data) as { runs: { steps: { result: string }[] }[]; counts: { failed: number } };
  assert.equal(parsed.counts.failed, 1);
  assert.equal(parsed.runs[0]!.steps[0]!.result, "line one\u2028line two");
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1]!;
  assert.doesNotThrow(() => new Function(script));
  assert.ok(!script.includes("innerHTML"), "recorded text is only ever set as textContent");
});
