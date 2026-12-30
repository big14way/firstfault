import assert from "node:assert/strict";
import { test } from "node:test";
import { locateQuote, parseProposal, verifyProposal } from "../src/verify.ts";
import { run } from "./helpers.ts";

const sample = () => {
  const r = run("x", ["lookup_order", "issue_refund"], { rich: true });
  r.steps[0]!.result = '{"item":"desk lamp","paid":42.5,"daysSinceDelivery":45}';
  r.steps[1]!.args = '{"orderId":"A-1","amount":425}';
  r.steps[1]!.text = "The order is within the 30 day window, so I will refund $425.";
  return r;
};

test("a quote that is in the step is found, whatever the spacing, case or quote marks", () => {
  const step = sample().steps[1]!;
  assert.equal(locateQuote(step, "the order is within  the 30 day window"), "text");
  assert.equal(locateQuote(step, '"amount":425'), "args");
  assert.equal(locateQuote(step, "within the 30 day window ... refund $425"), "text");
});

test("a quote that starts with the label the investigator saw is matched without the label", () => {
  const steps = sample().steps;
  assert.equal(locateQuote(steps[1]!, 'arguments: {"orderId":"A-1","amount":425}'), "args");
  assert.equal(locateQuote(steps[0]!, 'result: {"item":"desk lamp","paid":42.5'), "result");
  assert.equal(locateQuote(steps[1]!, 'arguments: {"orderId":"A-1","amount":900}'), null, "the label does not excuse a wrong quote");
});

test("a quote that is not in the step is not found", () => {
  const step = sample().steps[1]!;
  assert.equal(locateQuote(step, "the order was delivered 12 days ago"), null);
  assert.equal(locateQuote(step, "refund"), null, "too short to count as evidence");
});

test("a finding with a real quote from the wrong step passes", () => {
  const checked = verifyProposal(sample(), {
    failed: "yes",
    firstWrongStep: 2,
    cause: "It refunded more than was paid.",
    evidence: [{ step: 2, quote: "so I will refund $425" }, { step: 1, quote: '"paid":42.5,"daysSinceDelivery":45' }],
    confidence: 0.9
  });
  assert.equal(checked.ok, true);
  assert.equal(checked.evidence.length, 2);
});

test("a finding whose quote was made up is rejected", () => {
  const checked = verifyProposal(sample(), {
    failed: "yes",
    firstWrongStep: 2,
    cause: "It ignored the policy.",
    evidence: [{ step: 2, quote: "I will ignore the policy and refund anyway" }],
    confidence: 0.9
  });
  assert.equal(checked.ok, false);
  assert.equal(checked.evidence.length, 0);
});

test("a finding that only quotes other steps is rejected", () => {
  const checked = verifyProposal(sample(), {
    failed: "yes",
    firstWrongStep: 2,
    cause: "Too late.",
    evidence: [{ step: 1, quote: '"daysSinceDelivery":45' }],
    confidence: 0.9
  });
  assert.equal(checked.ok, false);
});

test("a step number outside the run is rejected", () => {
  const checked = verifyProposal(sample(), { failed: "yes", firstWrongStep: 9, cause: "", evidence: [], confidence: 1 });
  assert.equal(checked.ok, false);
});

test("a reply wrapped in a code fence is still read", () => {
  const proposal = parseProposal('```json\n{"failed":"yes","first_wrong_step":"2","cause":"x","evidence":[{"step":2,"quote":"abc"}],"confidence":0.8}\n```');
  assert.equal(proposal?.firstWrongStep, 2);
  assert.equal(proposal?.failed, "yes");
  assert.equal(parseProposal("I think it failed at step 2."), null);
});
