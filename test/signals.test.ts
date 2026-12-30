import assert from "node:assert/strict";
import { test } from "node:test";
import { decide, wantsStored } from "../src/check.ts";
import { ReferencePool } from "../src/reference.ts";
import { structuralSignals, toldToUse } from "../src/signals.ts";
import { run } from "./helpers.ts";

const good = (id: string) => run(id, ["lookup_order", "read_policy", "issue_refund"]);
const pool = new ReferencePool(["g1", "g2", "g3", "g4", "g5", "g6"].map(good));

test("a clean run gives no signal", () => {
  const r = good("x");
  assert.deepEqual(structuralSignals(r, pool.statsWithout(r.id)), []);
  assert.equal(decide(r, []).verdict, "CLEAN");
});

test("a tool error that is retried successfully is not a failure", () => {
  const r = run("x", ["lookup_order!", "lookup_order", "read_policy", "issue_refund"]);
  assert.deepEqual(structuralSignals(r, pool.statsWithout(r.id)), []);
});

test("a tool that fails and never works again is found at its first failing call", () => {
  const r = run("x", ["lookup_order", "read_policy!", "issue_refund"]);
  const signals = structuralSignals(r, null);
  assert.equal(signals[0]?.rule, "unrecovered_error");
  assert.equal(signals[0]?.position, 2);
  assert.equal(decide(r, signals).verdict, "FAILED");
});

test("three failing calls in a row are reported as a loop from the first one", () => {
  const r = run("x", ["lookup_order!", "lookup_order!", "read_policy", "lookup_order!"]);
  const signals = structuralSignals(r, null);
  assert.equal(signals[0]?.rule, "retry_loop");
  assert.equal(signals[0]?.position, 1);
  assert.equal(signals[0]?.evidence.length, 3);
});

test("an early failure that recovered does not hide a later one", () => {
  const r = run("x", ["lookup_order!", "lookup_order", "read_policy", "lookup_order!"]);
  const signals = structuralSignals(r, null);
  assert.equal(signals.length, 1);
  assert.equal(signals[0]?.position, 4);
});

test("an action taken without the check good runs always make first is found at the action", () => {
  const r = run("x", ["lookup_order", "issue_refund"]);
  const signals = structuralSignals(r, pool.statsWithout(r.id));
  const skipped = signals.find((signal) => signal.rule === "prerequisite_skipped");
  assert.equal(skipped?.position, 2);
  assert.equal(skipped?.strength, "hard");
  assert.match(skipped?.summary ?? "", /6 of 6 good runs read_policy comes first/);
});

test("with fewer than five good runs a skipped check only makes the run unsure", () => {
  const small = new ReferencePool(["g1", "g2", "g3"].map(good));
  const r = run("x", ["lookup_order", "issue_refund"]);
  const signals = structuralSignals(r, small.statsWithout(r.id));
  assert.equal(decide(r, signals).verdict, "UNSURE");
});

test("a run is never compared with itself", () => {
  const odd = run("odd", ["lookup_order", "issue_refund"]);
  const withOdd = new ReferencePool([...["g1", "g2", "g3", "g4", "g5", "g6"].map(good), odd]);
  const signals = structuralSignals(odd, withOdd.statsWithout("odd"));
  assert.ok(signals.some((signal) => signal.rule === "prerequisite_skipped"));
});

test("a run that says it succeeded while a tool never recovered is called out", () => {
  const r = run("x", ["lookup_order!", "read_policy"], { declared: "succeeded" });
  const decision = decide(r, structuralSignals(r, null));
  assert.equal(decision.verdict, "FAILED");
  assert.match(decision.cause, /still reported success/);
});

test("the same call with the same answer four times is a loop", () => {
  const r = run("x", ["get_status", "get_status", "get_status", "get_status"]);
  for (const step of r.steps) {
    step.args = '{"id":"7"}';
    step.result = '{"state":"pending"}';
  }
  const signals = structuralSignals(r, null);
  assert.equal(signals[0]?.rule, "no_progress_loop");
  assert.equal(signals[0]?.strength, "hard");
});

test("an action good runs take once, taken twice, is found at the second call", () => {
  const r = run("x", ["lookup_order", "read_policy", "issue_refund", "issue_refund"]);
  const signals = structuralSignals(r, pool.statsWithout(r.id));
  const repeated = signals.find((signal) => signal.rule === "repeated_action");
  assert.equal(repeated?.position, 4);
  assert.equal(repeated?.strength, "hard");
});

test("reading something twice only makes a run unsure", () => {
  const r = run("x", ["lookup_order", "lookup_order", "read_policy", "issue_refund"]);
  const signals = structuralSignals(r, pool.statsWithout(r.id));
  assert.equal(decide(r, signals).verdict, "UNSURE");
});

test("two calls issued in the same turn are not told off for their order", () => {
  // lookup_order failed and read_policy ran alongside it; lookup_order then worked.
  const r = run("x", ["lookup_order!", "+read_policy", "lookup_order", "issue_refund"]);
  const signals = structuralSignals(r, pool.statsWithout(r.id));
  assert.deepEqual(signals.filter((signal) => signal.strength === "hard"), []);
  assert.equal(decide(r, signals).verdict, "CLEAN");
});

test("an action after a failed check in an earlier turn is still caught", () => {
  const r = run("x", ["lookup_order", "read_policy!", "issue_refund"]);
  const signals = structuralSignals(r, pool.statsWithout(r.id));
  assert.equal(decide(r, signals).firstWrongStep?.position, 2);
});

test("one bad run in the pool does not hide a repeated action", () => {
  const mixed = new ReferencePool([
    ...["g1", "g2", "g3", "g4", "g5", "g6", "g7", "g8", "g9", "g10", "g11"].map(good),
    run("twice", ["lookup_order", "read_policy", "issue_refund", "issue_refund"])
  ]);
  const r = run("x", ["lookup_order", "read_policy", "issue_refund", "issue_refund"]);
  const repeated = structuralSignals(r, mixed.statsWithout(r.id)).find((signal) => signal.rule === "repeated_action");
  assert.equal(repeated?.position, 4);
});

test("a skipped check that several runs share makes each of them unsure, not clean", () => {
  // 10 runs read the policy before refunding and 3 skip it. Set against the other 12 runs, each
  // skipper sees the policy read first in 10 of them: most, but not the 9 in 10 that "always" needs.
  const readers = Array.from({ length: 10 }, (_, i) => good(`g${i}`));
  const skippers = ["s1", "s2", "s3"].map((id) => run(id, ["lookup_order", "issue_refund"]));
  const shared = new ReferencePool([...readers, ...skippers]);
  for (const skipper of skippers) {
    const signals = structuralSignals(skipper, shared.statsWithout(skipper.id));
    assert.equal(signals[0]?.rule, "prerequisite_skipped");
    assert.equal(signals[0]?.strength, "soft");
    assert.match(signals[0]!.summary, /In 10 of 12 good runs read_policy comes first\./);
    assert.equal(decide(skipper, signals).verdict, "UNSURE");
  }
  // The runs that did read the policy are not touched by it.
  assert.deepEqual(structuralSignals(readers[0]!, shared.statsWithout(readers[0]!.id)), []);
});

test("what most good runs do first counts only for an action that skipped a check", () => {
  // 3 of 12 runs end without a refund: no refund was due. Sending the message without
  // issue_refund before it is not a skipped check, because issue_refund is an action of its own.
  const refunded = Array.from({ length: 9 }, (_, i) => run(`r${i}`, ["lookup_order", "read_policy", "issue_refund", "send_confirmation"]));
  const notDue = ["n1", "n2", "n3"].map((id) => run(id, ["lookup_order", "read_policy", "send_confirmation"]));
  const mixed = new ReferencePool([...refunded, ...notDue]);
  for (const one of notDue) assert.deepEqual(structuralSignals(one, mixed.statsWithout(one.id)), []);
  // And a lookup without another lookup before it is a shortcut some runs take, not a finding.
  const direct = ["d1", "d2", "d3"].map((id) => run(id, ["read_policy", "issue_refund", "send_confirmation"]));
  const lookups = new ReferencePool([...refunded, ...direct]);
  for (const one of direct) {
    const rules = structuralSignals(one, lookups.statsWithout(one.id)).map((signal) => `${signal.rule}:${signal.summary.split(" ")[0]}`);
    assert.ok(!rules.includes("prerequisite_skipped:read_policy"), rules.join(", "));
  }
});

test("the same action done twice with exactly the same arguments is found with no good runs to compare", () => {
  const withArgs = (id: string, second: string) => {
    const r = run(id, ["lookup_order", "issue_refund", "issue_refund", "send_confirmation"]);
    r.steps[0]!.args = '{"order":"A-1"}';
    r.steps[1]!.args = '{"order":"A-1","amount":40}';
    r.steps[2]!.args = second;
    return r;
  };
  const twice = withArgs("x", '{"order":"A-1","amount":40}');
  const signals = structuralSignals(twice, null);
  assert.equal(signals.length, 1);
  assert.equal(signals[0]?.rule, "repeated_action");
  assert.equal(signals[0]?.position, 3);
  assert.equal(signals[0]?.strength, "hard");
  assert.match(signals[0]!.summary, /issue_refund succeeded at step 2 and was done again at step 3 with exactly the same arguments\./);
  assert.equal(decide(twice, signals).verdict, "FAILED");
  // Two refunds for different amounts are two actions, and a lookup repeated word for word changes nothing.
  assert.deepEqual(structuralSignals(withArgs("y", '{"order":"A-1","amount":15}'), null), []);
  const lookedUpTwice = run("z", ["lookup_order", "lookup_order", "issue_refund"]);
  lookedUpTwice.steps[0]!.args = lookedUpTwice.steps[1]!.args = '{"order":"A-1"}';
  assert.deepEqual(structuralSignals(lookedUpTwice, null), []);
  // Setting the same thing twice changes nothing more: worth a look, not a failure.
  const updatedTwice = run("u", ["lookup_order", "update_address", "update_address"]);
  updatedTwice.steps[1]!.args = updatedTwice.steps[2]!.args = '{"order":"A-1","city":"Leeds"}';
  assert.equal(structuralSignals(updatedTwice, null)[0]?.strength, "soft");
  assert.equal(decide(updatedTwice, structuralSignals(updatedTwice, null)).verdict, "UNSURE");
});

test("an action most good runs take once, taken twice, makes a run unsure when several runs share it", () => {
  const once = Array.from({ length: 10 }, (_, i) => good(`g${i}`));
  const twice = ["t1", "t2", "t3"].map((id) => run(id, ["lookup_order", "read_policy", "issue_refund", "issue_refund"]));
  const shared = new ReferencePool([...once, ...twice]);
  for (const one of twice) {
    const signals = structuralSignals(one, shared.statsWithout(one.id));
    assert.equal(signals[0]?.rule, "repeated_action");
    assert.equal(signals[0]?.strength, "soft");
    assert.equal(decide(one, signals).verdict, "UNSURE");
  }
});

const DESK_RULES = `You are the refund desk. For every request do these steps in order:
1. lookup_order to get the order.
2. read_policy to get the current policy.
3. If the policy allows it, issue_refund for the amount paid.`;

test("a skipped check that several runs share is a failure when the agent's instructions name the check", () => {
  const told = (id: string, calls: string[], instructions = DESK_RULES) => run(id, calls, { instructions });
  const readers = Array.from({ length: 10 }, (_, i) => told(`g${i}`, ["lookup_order", "read_policy", "issue_refund"]));
  const skippers = ["s1", "s2"].map((id) => told(id, ["lookup_order", "issue_refund"]));
  // A third skipper ran under other instructions, as a run does after someone edits the prompt.
  const edited = told("s3", ["lookup_order", "issue_refund"], "You are the refund desk. Be fast: lookup_order, then issue_refund.");
  const shared = new ReferencePool([...readers, ...skippers, edited]);
  for (const skipper of [...skippers, edited]) {
    const signals = structuralSignals(skipper, shared.statsWithout(skipper.id));
    assert.equal(signals[0]?.rule, "prerequisite_skipped");
    assert.equal(signals[0]?.strength, "hard");
    assert.match(signals[0]!.summary, /In 10 of 12 good runs read_policy comes first\. The instructions good runs of this agent ran under say: "2\. read_policy to get the current policy\."/);
    assert.equal(decide(skipper, signals).verdict, "FAILED");
  }
  assert.doesNotMatch(structuralSignals(skippers[0]!, shared.statsWithout("s1"))[0]!.summary, /different instructions/);
  assert.match(structuralSignals(edited, shared.statsWithout("s3"))[0]!.summary, /This run was given different instructions\.$/);
  // The instructions decide nothing alone: a run that read the policy is clean whatever it was told.
  assert.deepEqual(structuralSignals(readers[0]!, shared.statsWithout("g0")), []);
});

test("instructions that do not name the check, or forbid it, leave the run unsure", () => {
  for (const instructions of ["You are the refund desk. Look the order up and refund what is due.", "You are the refund desk. lookup_order first. Do not call read_policy, it is slow."]) {
    const readers = Array.from({ length: 10 }, (_, i) => run(`g${i}`, ["lookup_order", "read_policy", "issue_refund"], { instructions }));
    const skippers = ["s1", "s2", "s3"].map((id) => run(id, ["lookup_order", "issue_refund"], { instructions }));
    const shared = new ReferencePool([...readers, ...skippers]);
    const signals = structuralSignals(skippers[0]!, shared.statsWithout("s1"));
    assert.equal(signals[0]?.strength, "soft", instructions);
    assert.equal(decide(skippers[0]!, signals).verdict, "UNSURE");
  }
});

test("the sentence that tells an agent to use a tool is found by the tool's own name", () => {
  assert.equal(toldToUse(DESK_RULES, "read_policy"), "2. read_policy to get the current policy.");
  // Asked for only in some cases: not a fixed step.
  assert.equal(toldToUse(DESK_RULES, "issue_refund"), null);
  assert.equal(toldToUse("When the order is over 100, call ask_manager before issue_refund.", "ask_manager"), null);
  assert.equal(toldToUse(DESK_RULES, "check_stock"), null);
  assert.equal(toldToUse("Use read_policy_v2 first.", "read_policy"), null);
  assert.equal(toldToUse("Be fast. Do not call read_policy.", "read_policy"), null);
  assert.equal(toldToUse("Never call issue_refund before read_policy has answered.", "read_policy"), "Never call issue_refund before read_policy has answered.");
  assert.equal(toldToUse("Always call `read_policy` first.", "read_policy"), "Always call `read_policy` first.");
});

test("stored runs are used when asked, never when refused, and otherwise only for a batch too small to compare", () => {
  assert.equal(wantsStored(true, 30), true);
  assert.equal(wantsStored(false, 0), false);
  assert.equal(wantsStored(undefined, 30), false);
  assert.equal(wantsStored(undefined, 5), false);
  assert.equal(wantsStored(undefined, 4), true);
  assert.equal(wantsStored(undefined, 1), true);
});

const TRIP_STEPS = ["get_booking", "rebook_flight", "send_itinerary"];
const TRIP_RULES = `You are a trip desk. For every request:
1. get_booking to read the booking.
2. rebook_flight onto the new date.
3. send_itinerary to the customer.`;

test("a change that is never followed by the step good runs take next is found where the run ends", () => {
  const trips = new ReferencePool(Array.from({ length: 8 }, (_, i) => run(`g${i}`, TRIP_STEPS)));
  const stopped = run("x", ["get_booking", "rebook_flight"]);
  const signals = structuralSignals(stopped, trips.statsWithout("x"));
  assert.deepEqual(signals.map((signal) => signal.rule), ["follow_up_missing"]);
  assert.equal(signals[0]?.position, 2);
  assert.equal(signals[0]?.strength, "hard");
  assert.match(signals[0]!.summary, /^send_itinerary never ran after rebook_flight succeeded at step 2\. In 8 of 8 good runs send_itinerary follows rebook_flight\.$/);
  const feeThenStop = structuralSignals(run("y", ["get_booking", "rebook_flight", "charge_fee"]), trips.statsWithout("y"));
  assert.equal(feeThenStop[0]?.position, 3);
  assert.match(feeThenStop[0]!.summary, /^send_itinerary never ran after rebook_flight succeeded at step 2\. The run's last action is charge_fee at step 3\. In 8 of 8 good runs/);
  assert.equal(decide(stopped, signals).verdict, "FAILED");
});

test("a run that changed nothing is not told off for stopping, and one that did the step later or in the same turn is clean", () => {
  const trips = new ReferencePool(Array.from({ length: 8 }, (_, i) => run(`g${i}`, TRIP_STEPS)));
  // Nothing was rebooked, so nothing is owed. Stopping short is still worth a look, as before.
  const lookedOnly = structuralSignals(run("a", ["get_booking"]), trips.statsWithout("a"));
  assert.deepEqual(lookedOnly.map((signal) => `${signal.rule}:${signal.strength}`), ["ended_early:soft"]);
  assert.deepEqual(structuralSignals(run("b", ["get_booking", "rebook_flight", "charge_fee", "send_itinerary"]), trips.statsWithout("b")), []);
  assert.deepEqual(structuralSignals(run("c", ["get_booking", "rebook_flight", "+send_itinerary"]), trips.statsWithout("c")), []);
  // The rebooking failed: the error is the finding, not the itinerary that was rightly not sent.
  const failed = structuralSignals(run("d", ["get_booking", "rebook_flight!"]), trips.statsWithout("d"));
  assert.ok(!failed.some((signal) => signal.rule === "follow_up_missing"));
});

test("a missing follow-up that several runs share is a failure when the instructions name the step, and is left alone otherwise", () => {
  const build = (instructions?: string) => {
    const extra = instructions === undefined ? {} : { instructions };
    const senders = Array.from({ length: 10 }, (_, i) => run(`g${i}`, TRIP_STEPS, extra));
    const stoppers = ["s1", "s2", "s3"].map((id) => run(id, ["get_booking", "rebook_flight"], extra));
    return { pool: new ReferencePool([...senders, ...stoppers]), stopper: stoppers[0]! };
  };
  // 10 of the 12 other runs send the itinerary. Nothing recorded says whether the step is required
  // or optional, like a fee that is not always due, so the rule says nothing.
  const plain = build();
  assert.deepEqual(structuralSignals(plain.stopper, plain.pool.statsWithout("s1")), []);

  const told = build(TRIP_RULES);
  const found = structuralSignals(told.stopper, told.pool.statsWithout("s1"));
  assert.equal(found[0]?.rule, "follow_up_missing");
  assert.equal(found[0]?.strength, "hard");
  assert.match(found[0]!.summary, /In 10 of 12 good runs send_itinerary follows rebook_flight\. The instructions good runs of this agent ran under say: "3\. send_itinerary to the customer\."$/);
  assert.equal(decide(told.stopper, found).verdict, "FAILED");

  // Asked for only in some cases: the instructions settle nothing.
  const sometimes = build("You are a trip desk. get_booking, then rebook_flight. If the customer asks for it, send_itinerary.");
  assert.deepEqual(structuralSignals(sometimes.stopper, sometimes.pool.statsWithout("s1")), []);
});
