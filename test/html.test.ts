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

test("a report with no failed run says so and leaves the fault groups out", () => {
  const clean: Finding = { ...finding, runId: "fine", verdict: "CLEAN", firstWrongStep: null, cause: "", evidence: [] };
  const html = reportPage(assemble([clean], [run("fine", ["lookup_order"])], { source: "runs.json", trajectdb: "http://x", readBy: "rules only", generatedAt: "now" }));
  assert.ok(html.includes("No run failed."));
  assert.ok(!html.includes('id="groups"'));
  assert.ok(!html.includes('href="#groups"'));
});

test("a fault group is stated with its step name escaped", () => {
  const step = { position: 1, recordedIndex: null, spanId: "s1", name: "<b>lookup", actor: "desk" };
  const one: Finding = { ...finding, runId: "one", firstWrongStep: step };
  const two: Finding = { ...finding, runId: "two", firstWrongStep: step };
  const html = reportPage(assemble([one, two], [run("one", ["lookup_order"]), run("two", ["lookup_order"])], { source: "runs.json", trajectdb: "http://x", readBy: "rules only", generatedAt: "now" }));
  assert.ok(html.includes("2 runs failed."));
  assert.ok(html.includes("<h3>&lt;b&gt;lookup</h3>"));
  assert.ok(html.includes('data-run="one"'));
  assert.ok(!html.includes("<b>lookup"));
});

test("the opening line says in plain words where the runs came from, who read them and when", () => {
  const clean: Finding = { ...finding, runId: "fine", verdict: "CLEAN", firstWrongStep: null, cause: "", evidence: [] };
  const html = reportPage(assemble([clean], [run("fine", ["lookup_order"])], { source: "runs.json", trajectdb: "http://x", readBy: "rules alone, with no model", generatedAt: "2026-12-30T16:07:31.123Z" }));
  assert.ok(html.includes("<p>1 run checked, from runs.json. Read by rules alone, with no model.</p>"));
  assert.ok(html.includes("Made on 30 Dec 2026 at 16:07 UTC from runs.json."));
});

test("the page asks the network for nothing: typeface and pictures travel inside the file", () => {
  const html = page("ok");
  assert.ok(html.includes("@font-face"));
  assert.ok(html.includes("url(data:image/avif;base64,"));
  assert.equal(html.match(/\.photo-desk \{/g)?.length, 1);
  assert.equal(html.match(/class="art photo-desk"/g)?.length, 2);
  assert.equal(html.match(/(?:src|href)="https?:/g), null);
  assert.equal(html.match(/url\(https?:/g), null);
});
