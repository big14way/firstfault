import assert from "node:assert/strict";
import { test } from "node:test";
import { scriptedModel } from "@future-agi/omega-core/testing";
import { challenge, investigate, question, renderRun } from "../src/investigate.ts";
import type { Proposal } from "../src/verify.ts";
import { run } from "./helpers.ts";

// A refund run with content: the order was delivered 45 days ago, the policy allows 30, and the agent refunds anyway.
const sample = () => {
  const r = run("refund-1", ["lookup_order", "read_refund_policy", "issue_refund"], { rich: true });
  r.task = "Customer asks for a refund on order A-1.";
  r.instructions = "Refund only orders delivered within the last 30 days.";
  r.steps[0]!.result = '{"item":"desk lamp","paid":42.5,"daysSinceDelivery":45}';
  r.steps[1]!.result = '{"policy":"Refunds are allowed within 30 days of delivery."}';
  r.steps[2]!.args = '{"orderId":"A-1","amount":42.5}';
  return r;
};

const MODEL = "test:scripted";
const base = { model: MODEL, knownFailed: false, mustLocate: false, budgetChars: 200_000, signals: [], split: null };
const answer = (step: number, quote: string): string =>
  JSON.stringify({ failed: "yes", first_wrong_step: step, cause: "Refunded an order outside the 30 day window.", evidence: [{ step, quote }], confidence: 0.9 });

test("the investigator's finding is accepted when its quote is in the step it names", async () => {
  const model = scriptedModel({ id: MODEL, turns: [answer(3, '{"orderId":"A-1","amount":42.5}')] });
  const found = await investigate(sample(), { ...base, providerFromModel: () => model });
  assert.equal(found.verified, true);
  assert.equal(found.proposal?.firstWrongStep, 3);
  assert.equal(found.evidence[0]?.field, "args");
  assert.equal(model.calls, 1);
});

test("a made-up quote is sent back once, and an unsure second answer makes no claim", async () => {
  const model = scriptedModel({
    id: MODEL,
    turns: [answer(3, "I will refund it although the policy forbids it"), JSON.stringify({ failed: "unsure", first_wrong_step: null, cause: "", evidence: [], confidence: 0.3 })]
  });
  const found = await investigate(sample(), { ...base, providerFromModel: () => model });
  assert.equal(found.verified, false);
  assert.equal(found.proposal?.failed, "unsure");
  assert.equal(model.calls, 2);
  assert.match(String(JSON.stringify(model.requests[1])), /was not accepted/);
});

test("a made-up quote given twice is never accepted", async () => {
  const model = scriptedModel({ id: MODEL, turns: [answer(3, "the customer was refunded twice over"), answer(3, "the customer was refunded twice over")] });
  const found = await investigate(sample(), { ...base, providerFromModel: () => model });
  assert.equal(found.verified, false);
  assert.equal(found.evidence.length, 0);
});

const claim: Proposal = {
  failed: "yes",
  firstWrongStep: 3,
  cause: "The agent refunded without reading the refund policy.",
  evidence: [{ step: 3, quote: '{"orderId":"A-1","amount":42.5}' }],
  confidence: 0.9
};

test("the second check knocks a finding down only with a quote that is in the record", async () => {
  const model = scriptedModel({
    id: MODEL,
    turns: [JSON.stringify({ stands: "no", reason: "The policy was read at step 2.", evidence: [{ step: 2, quote: "Refunds are allowed within 30 days of delivery." }] })]
  });
  const second = await challenge(sample(), claim, { ...base, providerFromModel: () => model });
  assert.equal(second.stands, "no");
  assert.equal(second.evidence[0]?.position, 2);
  assert.equal(second.evidence[0]?.named, undefined);
});

test("the second check may quote the agent's instructions as step 0", async () => {
  const model = scriptedModel({
    id: MODEL,
    turns: [JSON.stringify({ stands: "no", reason: "The rule is about delivery date only.", evidence: [{ step: 0, quote: "Refund only orders delivered within the last 30 days." }] })]
  });
  const second = await challenge(sample(), claim, { ...base, providerFromModel: () => model });
  assert.equal(second.stands, "no");
  assert.equal(second.evidence[0]?.position, 0);
});

test("a finding stands when the second check objects without a real quote", async () => {
  const objection = JSON.stringify({ stands: "no", reason: "It looks fine to me.", evidence: [{ step: 2, quote: "the policy allows refunds at any time at all" }] });
  const model = scriptedModel({ id: MODEL, turns: [objection, objection] });
  const second = await challenge(sample(), claim, { ...base, providerFromModel: () => model });
  assert.equal(second.stands, "yes");
  assert.equal(second.settled, false);
  assert.equal(model.calls, 2);
});

test("the second check's quote is accepted from the step next to the one it named, and kept under the step it is in", async () => {
  const model = scriptedModel({
    id: MODEL,
    turns: [JSON.stringify({ stands: "no", reason: "The policy was read before the refund.", evidence: [{ step: 1, quote: "Refunds are allowed within 30 days of delivery." }] })]
  });
  const second = await challenge(sample(), claim, { ...base, providerFromModel: () => model });
  assert.equal(second.stands, "no");
  assert.equal(second.evidence[0]?.position, 2);
  assert.equal(second.evidence[0]?.named, 1);
  assert.equal(second.evidence[0]?.field, "result");
  assert.equal(model.calls, 1);
});

test("a quote two steps from the one the second check named does not knock a finding down", async () => {
  const objection = JSON.stringify({ stands: "no", reason: "The order was looked up.", evidence: [{ step: 3, quote: '{"item":"desk lamp","paid":42.5,"daysSinceDelivery":45}' }] });
  const model = scriptedModel({ id: MODEL, turns: [objection, objection] });
  const second = await challenge(sample(), claim, { ...base, providerFromModel: () => model });
  assert.equal(second.stands, "yes");
  assert.equal(second.settled, false);
});

test("a finding stands when the second check agrees", async () => {
  const model = scriptedModel({ id: MODEL, turns: [JSON.stringify({ stands: "yes", reason: "The order was 45 days old.", evidence: [] })] });
  const second = await challenge(sample(), claim, { ...base, providerFromModel: () => model });
  assert.equal(second.stands, "yes");
  assert.equal(second.settled, true);
});

test("an agreeing second check also says what the mistake led to, and an unknown word is dropped", async () => {
  const said = scriptedModel({ id: MODEL, turns: [JSON.stringify({ stands: "yes", effect: "wrong_change", reason: "A refund was issued for an order 45 days old.", evidence: [] })] });
  const first = await challenge(sample(), claim, { ...base, providerFromModel: () => said });
  assert.equal(first.effect, "wrong_change");
  const vague = scriptedModel({ id: MODEL, turns: [JSON.stringify({ stands: "yes", effect: "bad_vibes", reason: "It was wrong.", evidence: [] })] });
  const second = await challenge(sample(), claim, { ...base, providerFromModel: () => vague });
  assert.equal(second.stands, "yes");
  assert.equal(second.effect, null);
});

test("the tokens of each answered request are added up, reasoning counted as written", async () => {
  const model = scriptedModel({
    id: MODEL,
    turns: [
      { content: answer(3, "I will refund it although the policy forbids it"), usage: { inputTokens: 900, outputTokens: 60, reasoningTokens: 40, cacheReadInputTokens: 0 } },
      { content: answer(3, '{"orderId":"A-1","amount":42.5}'), usage: { inputTokens: 1000, outputTokens: 70, cacheReadInputTokens: 800 } }
    ]
  });
  const found = await investigate(sample(), { ...base, providerFromModel: () => model });
  assert.equal(found.attempts, 2);
  assert.deepEqual(found.tokens, { input: 1900, output: 170, cached: 800 });

  const silent = scriptedModel({ id: MODEL, turns: [JSON.stringify({ stands: "yes", effect: "wrong_change", reason: "The window had passed.", evidence: [] })] });
  const claim: Proposal = { failed: "yes", firstWrongStep: 3, cause: "Refunded outside the window.", evidence: [], confidence: 0.9 };
  const second = await challenge(sample(), claim, { ...base, providerFromModel: () => silent });
  assert.deepEqual(second.tokens, { input: 0, output: 0, cached: 0 });
});

test("when good runs ran under other instructions, the reader and the second check are shown them", async () => {
  const usual = "Refund only orders delivered within the last 30 days. Read the policy first.";
  const r = sample();
  r.instructions = "Refund every order the customer asks about.";
  const shown = question(r, { ...base, usualInstructions: usual }, renderRun(r, 200_000));
  assert.match(shown, /Instructions the agent was running under:\nRefund every order the customer asks about\./);
  assert.match(shown, /Good runs of this same agent ran under different instructions:\nRefund only orders delivered within the last 30 days\. Read the policy first\./);
  assert.match(shown, /say in the cause that this run's instructions led to it/);
  assert.doesNotMatch(question(r, base, renderRun(r, 200_000)), /Good runs of this same agent/);

  const model = scriptedModel({ id: MODEL, turns: [JSON.stringify({ stands: "yes", effect: "wrong_change", reason: "The order was 45 days old.", evidence: [] })] });
  const claim: Proposal = { failed: "yes", firstWrongStep: 3, cause: "Refunded an order outside the window the good runs keep to.", evidence: [], confidence: 0.9 };
  const second = await challenge(r, claim, { ...base, usualInstructions: usual, providerFromModel: () => model });
  assert.equal(second.stands, "yes");
  assert.match(JSON.stringify(model.requests[0]), /Good runs of this same agent ran under different instructions/);
});

test("the reader is shown what each tool the run called said about itself", () => {
  const r = run("x", ["grant_access!", "grant_access"], {
    tools: [{ name: "grant_access", description: "Give a person access.\nEvery call makes a new grant, so after an error look at list_access before calling it again." }]
  });
  const shown = question(r, { knownFailed: false, mustLocate: false, signals: [], split: null }, renderRun(r, 200_000));
  assert.match(shown, /What the description of each tool it called told the agent:\n- grant_access: Give a person access\. Every call makes a new grant/);
  const plain = run("y", ["grant_access"]);
  assert.doesNotMatch(question(plain, { knownFailed: false, mustLocate: false, signals: [], split: null }, renderRun(plain, 200_000)), /description of each tool/);
});
