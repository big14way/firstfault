import assert from "node:assert/strict";
import { test } from "node:test";
import { copiesAmong, decide, wantsStored } from "../src/check.ts";
import { ReferencePool } from "../src/reference.ts";
import { bareName, changesSomething, readAs, readingOpens, saidOtherwise, saidToDo, describedAs, shownAs, closingSource, hadLastWord, referencesIn, replyWords, ruledOut, sameArgs, structuralSignals, toldBefore, toldSometimes, toldToUse, valueSources, workedOutFrom, asksForADay, repliesAbout, putBefore, jobsNaming } from "../src/signals.ts";
import type { Run } from "../src/types.ts";
import { run } from "./helpers.ts";

const good = (id: string) => run(id, ["lookup_order", "read_policy", "issue_refund"]);
const pool = new ReferencePool(Array.from({ length: 12 }, (_, i) => good(`g${i + 1}`)));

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

test("an action taken without the check good runs always make first is found at the action, and by itself only makes the run unsure", () => {
  const r = run("x", ["lookup_order", "issue_refund"]);
  const signals = structuralSignals(r, pool.statsWithout(r.id));
  const skipped = signals.find((signal) => signal.rule === "prerequisite_skipped");
  assert.equal(skipped?.position, 2);
  // A habit of good runs is not a rule, however many of them share it.
  assert.equal(skipped?.strength, "soft");
  assert.equal(skipped?.summary, "issue_refund ran at step 2 without read_policy before it. In 12 of 12 good runs read_policy comes first. Nothing recorded says read_policy is required, so this alone is not counted as a failure.");
  assert.equal(decide(r, signals).verdict, "UNSURE");
  const many = new ReferencePool(Array.from({ length: 60 }, (_, i) => good(`g${i + 1}`)));
  assert.equal(decide(r, structuralSignals(r, many.statsWithout(r.id))).verdict, "UNSURE");
});

test("the skipped check is a failure when the instructions good runs ran under name it", () => {
  const told = "Refund desk. First lookup_order. Then read_policy to get the current policy. Then issue_refund.";
  const guided = new ReferencePool(Array.from({ length: 12 }, (_, i) => run(`g${i + 1}`, ["lookup_order", "read_policy", "issue_refund"], { instructions: told })));
  const r = run("x", ["lookup_order", "issue_refund"], { instructions: told });
  const signals = structuralSignals(r, guided.statsWithout(r.id));
  assert.equal(signals[0]?.strength, "hard");
  assert.match(signals[0]!.summary, /In 12 of 12 good runs read_policy comes first\. The instructions good runs of this agent ran under say: "Then read_policy to get the current policy\."$/);
  assert.equal(decide(r, signals).verdict, "FAILED");
});

test("a step counts as changing something by the verb its name opens with", () => {
  for (const name of ["dispense_item", "disburse_grant", "adjust_salary", "increase_limit", "waive_fee", "reverse_charge", "open_hr_case", "issue_refund", "rebook_flight", "cancelOrder", "exchange_delivered_order_items", "modify_pending_order_address", "return_delivered_order_items", "transfer_to_human_agents", "SetAddress", "erase_customer", "reset_password", "settle_invoice", "escalate_ticket"]) {
    assert.equal(changesSomething(name), true, name);
  }
  for (const name of ["read_refund_policy", "get_user_details", "find_user_id_by_email", "emails_list", "settings_get", "bookings_search", "calculate", "think", "load_day", "bank_lookup", "settings_list"]) {
    assert.equal(changesSomething(name), false, name);
  }
});

test("steps that start, record, lock or forward something change it; names that only begin like those verbs do not", () => {
  for (const name of ["record_result", "start_assay", "stopJob", "launch_campaign", "trigger_build", "mark_paid", "lock_account", "block_card", "forward_email", "reply_to_ticket", "renew_licence", "restart_service", "rollback_release", "provision_seat", "install_agent", "rotate_key", "promote_build", "enqueue_job", "clone_repo", "flag_transaction"]) {
    assert.equal(changesSomething(name), true, name);
  }
  for (const name of ["records_list", "startup_status", "recorder_info", "markets_get", "locker_lookup", "blockers_list", "flags_get", "replies_list", "run_query", "open_file", "log_search"]) {
    assert.equal(changesSomething(name), false, name);
  }
  // Undoing a change is a change: un- before any of the verbs. A word that only begins that way is not.
  for (const name of ["unpublish_post", "unarchive_thread", "unassignSeat", "desk.unapprove_claim"]) assert.equal(changesSomething(name), true, name);
  for (const name of ["unread_count", "unsigned_forms", "unit_lookup", "unapproved_list", "understand_request"]) assert.equal(changesSomething(name), false, name);
});

const SHOP_GOOD = [
  ...Array.from({ length: 8 }, (_, i) => run(`n${i}`, ["find_by_name", "get_order", "cancel_order"])),
  ...Array.from({ length: 4 }, (_, i) => run(`e${i}`, ["find_by_email", "get_order", "cancel_order"]))
];

test("a failed lookup the run got round is unsure; one it never got past, or that a later step needed, is a failure", () => {
  // Good runs here always look the order up before cancelling, and find the customer in one of three ways.
  const shop = new ReferencePool([
    ...Array.from({ length: 5 }, (_, i) => run(`a${i}`, ["find_by_name", "get_order", "cancel_order"])),
    ...Array.from({ length: 4 }, (_, i) => run(`b${i}`, ["find_by_email", "get_order", "cancel_order"])),
    ...Array.from({ length: 4 }, (_, i) => run(`c${i}`, ["find_by_phone", "get_order", "cancel_order"]))
  ]);
  const round = run("x", ["find_by_email!", "find_by_phone", "get_order", "cancel_order"]);
  const signals = structuralSignals(round, shop.statsWithout("x"));
  assert.deepEqual(signals.map((signal) => [signal.rule, signal.strength]), [["unrecovered_error", "soft"]]);
  assert.match(signals[0]!.summary, /^find_by_email failed at step 1 and was never called successfully after that\. The run carried on\. Nothing it did afterwards is a step good runs take only after find_by_email, so it may have got what it needed another way\.$/);
  assert.equal(decide(round, signals).verdict, "UNSURE");

  const stuck = run("y", ["find_by_email!"]);
  assert.equal(structuralSignals(stuck, shop.statsWithout("y"))[0]?.strength, "hard");
  const needed = run("z", ["find_by_name", "get_order!", "cancel_order"]);
  const found = structuralSignals(needed, shop.statsWithout("z")).find((signal) => signal.rule === "unrecovered_error");
  assert.equal(found?.strength, "hard");
  assert.doesNotMatch(found!.summary, /another way/);
  // With no good runs to compare with, a tool that never worked again is reported as before.
  assert.equal(structuralSignals(round, null)[0]?.strength, "hard");
});

test("a refused change is unsure when another change went through after it, and a failure when none did", () => {
  const desk = new ReferencePool([
    ...Array.from({ length: 6 }, (_, i) => run(`a${i}`, ["get_order", "exchange_items"])),
    ...Array.from({ length: 6 }, (_, i) => run(`b${i}`, ["get_order", "return_items"]))
  ]);
  const other = run("x", ["get_order", "exchange_items!", "return_items"]);
  const signals = structuralSignals(other, desk.statsWithout("x"));
  assert.deepEqual(signals.map((signal) => [signal.rule, signal.strength]), [["unrecovered_error", "soft"]]);
  assert.match(signals[0]!.summary, /The run carried on and return_items succeeded at step 3\. Nothing it did afterwards is a step good runs take only after exchange_items, so it may have done the job another way\.$/);
  const none = run("y", ["get_order", "exchange_items!", "get_order"]);
  assert.equal(structuralSignals(none, desk.statsWithout("y"))[0]?.strength, "hard");
  // The refund desk: good runs send the confirmation only after the refund went through.
  const confirmed = run("z", ["lookup_order", "read_policy", "issue_refund!", "send_confirmation"]);
  const refunds = new ReferencePool(Array.from({ length: 12 }, (_, i) => run(`g${i}`, ["lookup_order", "read_policy", "issue_refund", "send_confirmation"])));
  assert.equal(structuralSignals(confirmed, refunds.statsWithout("z"))[0]?.strength, "hard");
});

test("two lookups good runs use one or the other of stand in for each other", () => {
  const shop = new ReferencePool(SHOP_GOOD);
  assert.deepEqual(shop.statsWithout("x").standIns.get("find_by_email"), ["find_by_name"]);
  assert.equal(shop.statsWithout("x").standIns.get("get_order"), undefined);
  // Not found by email, then found by name: the run recovered, as it would have on a retry.
  assert.deepEqual(structuralSignals(run("x", ["find_by_email!", "find_by_name", "get_order", "cancel_order"]), shop.statsWithout("x")), []);
  // Only the eight runs found by name went on to refund, so find_by_name comes first in 8 of 8; a run found by email is not told off for it.
  const refunds = new ReferencePool([
    ...Array.from({ length: 12 }, (_, i) => run(`n${i}`, ["find_by_name", "get_order", "issue_refund"])),
    ...Array.from({ length: 4 }, (_, i) => run(`e${i}`, ["find_by_email", "get_order"]))
  ]);
  assert.deepEqual(structuralSignals(run("y", ["find_by_email", "get_order", "issue_refund"]), refunds.statsWithout("y")), []);
  const neither = structuralSignals(run("z", ["get_order", "issue_refund"]), refunds.statsWithout("z"));
  assert.equal(neither.find((signal) => signal.rule === "prerequisite_skipped" && /without find_by_name/.test(signal.summary))?.strength, "soft");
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

test("an action good runs take once, taken twice, is found at the second call and makes the run unsure", () => {
  const r = run("x", ["lookup_order", "read_policy", "issue_refund", "issue_refund"]);
  const signals = structuralSignals(r, pool.statsWithout(r.id));
  const repeated = signals.find((signal) => signal.rule === "repeated_action");
  assert.equal(repeated?.position, 4);
  // Two refunds can be for two orders: without the arguments to compare, the run is unsure.
  assert.equal(repeated?.strength, "soft");
  assert.match(repeated!.summary, /12 of 12 good runs do it exactly once\. Doing it twice can be right, so this alone is not counted as a failure\.$/);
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

const PAY_RULES = `You are the payroll desk.
1. Open the ticket with get_request.
2. Confirm who you are talking to with verify_identity before you change bank details or pay anything.
3. For an off-cycle payment, work the amount out with compute_pay. Pay it with pay_offcycle.
4. Change bank details with update_bank_details, then confirm with read_bank_details that the new account is stored.
5. Change a salary with adjust_salary.
6. Send the employee a message with email_employee when something was changed or paid.`;
const payroll = (id: string, job: string[], first = ["get_request", "verify_identity"]) => run(id, [...first, ...job, "email_employee"], { instructions: PAY_RULES });
const BANK_JOB = ["update_bank_details", "read_bank_details"];
const PAY_JOB = ["compute_pay", "pay_offcycle"];

test("a run doing another of the agent's jobs is not held to the steps of the job most good runs did", () => {
  const banks = Array.from({ length: 5 }, (_, i) => payroll(`b${i}`, BANK_JOB));
  const pays = Array.from({ length: 3 }, (_, i) => payroll(`p${i}`, PAY_JOB));
  const mixed = new ReferencePool([...banks, ...pays]);
  for (const one of [...banks, ...pays]) assert.deepEqual(structuralSignals(one, mixed.statsWithout(one.id)), [], one.id);
  // With only bank changes to go by, a payment and a pay rise are still not failed for the bank steps:
  // each got to the closing message by a change of its own that the instructions name.
  const onlyBanks = new ReferencePool(Array.from({ length: 10 }, (_, i) => payroll(`b${i}`, BANK_JOB)));
  for (const other of [payroll("p", PAY_JOB), payroll("s", ["adjust_salary"])]) {
    assert.deepEqual(structuralSignals(other, onlyBanks.statsWithout(other.id)).filter((signal) => signal.strength === "hard"), [], other.id);
  }
  // A run that made no change of its own and sent the closing message is still pointed out.
  const nothingDone = payroll("n", []);
  assert.equal(structuralSignals(nothingDone, onlyBanks.statsWithout("n")).some((signal) => signal.rule === "prerequisite_skipped" && signal.about === "without update_bank_details"), true);
  // The check every job makes is still asked of each of them.
  const unchecked = payroll("u", BANK_JOB, ["get_request"]);
  const found = structuralSignals(unchecked, mixed.statsWithout("u"));
  assert.equal(found[0]?.rule, "prerequisite_skipped");
  assert.equal(found[0]?.about, "without verify_identity");
  assert.equal(found[0]?.strength, "hard");
  const unpaid = payroll("v", PAY_JOB, ["get_request"]);
  assert.equal(structuralSignals(unpaid, new ReferencePool([...banks, ...Array.from({ length: 5 }, (_, i) => payroll(`q${i}`, PAY_JOB))]).statsWithout("v")).some((signal) => signal.about === "without verify_identity" && signal.strength === "hard"), true);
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
  const trips = new ReferencePool(Array.from({ length: 12 }, (_, i) => run(`g${i}`, TRIP_STEPS, { instructions: TRIP_RULES })));
  const stopped = run("x", ["get_booking", "rebook_flight"], { instructions: TRIP_RULES });
  const signals = structuralSignals(stopped, trips.statsWithout("x"));
  assert.deepEqual(signals.map((signal) => signal.rule), ["follow_up_missing"]);
  assert.equal(signals[0]?.position, 2);
  assert.equal(signals[0]?.strength, "hard");
  assert.equal(signals[0]!.summary, 'send_itinerary never ran after rebook_flight succeeded at step 2. In 12 of 12 good runs send_itinerary follows rebook_flight. The instructions good runs of this agent ran under say: "3. send_itinerary to the customer."');
  const feeThenStop = structuralSignals(run("y", ["get_booking", "rebook_flight", "charge_fee"], { instructions: TRIP_RULES }), trips.statsWithout("y"));
  assert.equal(feeThenStop[0]?.position, 3);
  assert.match(feeThenStop[0]!.summary, /^send_itinerary never ran after rebook_flight succeeded at step 2\. The run's last action is charge_fee at step 3\. In 12 of 12 good runs/);
  assert.equal(decide(stopped, signals).verdict, "FAILED");
  // With no instructions recorded, the same missing step is a habit that was not kept: unsure.
  const bare = new ReferencePool(Array.from({ length: 12 }, (_, i) => run(`g${i}`, TRIP_STEPS)));
  const unsure = structuralSignals(run("x", ["get_booking", "rebook_flight"]), bare.statsWithout("x"));
  assert.equal(unsure[0]?.strength, "soft");
  assert.match(unsure[0]!.summary, /In 12 of 12 good runs send_itinerary follows rebook_flight\. Nothing recorded says send_itinerary is required, so this alone is not counted as a failure\.$/);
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

test("a failure that is only in a tool's reply is found like a recorded one, with the reply as evidence", () => {
  const r = run("x", ["lookup_order", "read_policy", "issue_refund!", "send_confirmation"]);
  const refund = r.steps[2]!;
  refund.saidFailed = true;
  refund.error = "";
  refund.result = '{"ok":false,"error":"card account closed"}';
  const signals = structuralSignals(r, null);
  assert.equal(signals[0]?.rule, "unrecovered_error");
  assert.equal(signals[0]?.position, 3);
  assert.equal(signals[0]?.strength, "hard");
  assert.deepEqual(signals[0]?.evidence, [{ position: 3, field: "result", quote: '{"ok":false,"error":"card account closed"}' }]);
  assert.match(signals[0]!.summary, /recorded as successful; the failure is in its reply/);
  assert.match(signals[0]!.query, /tool_result/);
});

test("a reply that says it failed, followed by a call of the same tool that worked, is not a failure", () => {
  const r = run("x", ["lookup_order", "read_policy", "issue_refund!", "issue_refund"]);
  r.steps[2]!.saidFailed = true;
  assert.deepEqual(structuralSignals(r, null), []);
});

// An agent with two normal ways through its work: giving access and taking it away.
const grantPath = (id: string) => run(id, ["get_employee", "get_system", "grant_access", "update_ticket"]);
const removePath = (id: string) => run(id, ["get_employee", "list_access", "revoke_access", "update_ticket"]);
const twoPaths = new ReferencePool([
  ...Array.from({ length: 10 }, (_, i) => grantPath(`grant${i + 1}`)),
  ...Array.from({ length: 4 }, (_, i) => removePath(`remove${i + 1}`))
]);

test("a step most good runs take first is not expected on the agent's other path", () => {
  const removal = removePath("x");
  assert.deepEqual(structuralSignals(removal, twoPaths.statsWithout(removal.id)), []);
});

test("the same step skipped on the path that does take it is still pointed out", () => {
  const skipped = run("x", ["get_employee", "grant_access", "update_ticket"]);
  const signals = structuralSignals(skipped, twoPaths.statsWithout(skipped.id));
  assert.equal(signals[0]?.rule, "prerequisite_skipped");
  assert.match(signals[0]!.summary, /grant_access ran at step 2 without get_system before it/);
  assert.equal(decide(skipped, signals).verdict, "UNSURE");
});

test("a lookup made twice with different arguments is not a repeat; made twice with the same ones it is", () => {
  const twice = run("x", ["get_employee", "get_system", "get_system", "grant_access", "update_ticket"]);
  twice.steps[1]!.args = '{"system":"wiki"}';
  twice.steps[2]!.args = '{"system":"crm"}';
  assert.deepEqual(structuralSignals(twice, twoPaths.statsWithout(twice.id)).filter((signal) => signal.rule === "repeated_action"), []);
  twice.steps[2]!.args = '{"system":"wiki"}';
  assert.equal(structuralSignals(twice, twoPaths.statsWithout(twice.id)).filter((signal) => signal.rule === "repeated_action").length, 1);
});

test("a check the instructions name counts against a step that changes something, not against a lookup or the closing step", () => {
  const rules = "Read the table with get_table and the days in question with list_days before you change anything.";
  // Two ways through the work: repairing days, and erasing a customer. Both end on close_request.
  const desk = new ReferencePool([
    ...Array.from({ length: 8 }, (_, i) => run(`repair${i + 1}`, ["get_table", "list_days", "update_day", "close_request"], { instructions: rules })),
    ...Array.from({ length: 4 }, (_, i) => run(`erase${i + 1}`, ["find_customer", "erase_customer", "close_request"], { instructions: rules }))
  ]);

  // A question: the days are looked up and nothing is changed before the request is closed.
  const question = run("x", ["list_days", "close_request"], { instructions: rules });
  const asked = structuralSignals(question, desk.statsWithout(question.id));
  assert.deepEqual(asked.map((signal) => signal.strength), ["soft"]);
  assert.match(asked[0]!.summary, /^list_days ran at step 1 without get_table before it\. .* list_days changes nothing, so this alone is not counted as a failure\.$/);
  assert.equal(decide(question, asked).verdict, "UNSURE");

  // The same check left out before a change is still a failure, at the change, with the sentence quoted.
  const changed = run("y", ["list_days", "update_day", "close_request"], { instructions: rules });
  const signals = structuralSignals(changed, desk.statsWithout(changed.id));
  const change = signals.find((signal) => signal.strength === "hard");
  assert.match(change!.summary, /^update_day ran at step 2 without get_table before it\./);
  assert.equal(decide(changed, signals).verdict, "FAILED");
  assert.equal(decide(changed, signals).firstWrongStep?.name, "update_day");
});

test("with arguments recorded, a call that failed twice as it was and never went through is found, though the tool worked for other arguments", () => {
  const days = (id: string, steps: string[], loads: string[]) => {
    const r = run(id, steps);
    let n = 0;
    for (const step of r.steps) if (step.name === "load_day") step.args = `{"day":"${loads[n++]}"}`;
    return r;
  };
  const repairs = new ReferencePool(Array.from({ length: 8 }, (_, i) => days(`g${i + 1}`, ["list_days", "load_day", "check_day", "load_day", "check_day", "close_request"], ["04-01", "04-02"])));

  // 2 April fails, fails again on the retry, and the run moves on to 4 April, which loads.
  const lost = days("x", ["list_days", "load_day", "check_day", "load_day!", "load_day!", "load_day", "check_day", "close_request"], ["04-01", "04-02", "04-02", "04-04"]);
  const signals = structuralSignals(lost, repairs.statsWithout(lost.id));
  assert.equal(signals[0]?.rule, "unrecovered_error");
  assert.equal(signals[0]?.strength, "hard");
  assert.match(signals[0]!.summary, /^load_day failed at step 4, failed again with the same arguments at step 5, and never succeeded with them\. It worked at step 6 with other arguments\.$/);
  assert.equal(decide(lost, signals).firstWrongStep?.position, 4);

  // The retry worked: recovered. An error put right with other arguments: not the same call, so no finding.
  const retried = days("y", ["list_days", "load_day!", "load_day!", "load_day", "check_day", "close_request"], ["04-01", "04-01", "04-01"]);
  assert.deepEqual(structuralSignals(retried, repairs.statsWithout(retried.id)).filter((signal) => signal.rule === "unrecovered_error"), []);
  const corrected = days("z", ["list_days", "load_day!", "load_day", "check_day", "close_request"], ["1 April", "04-01"]);
  assert.deepEqual(structuralSignals(corrected, repairs.statsWithout(corrected.id)).filter((signal) => signal.rule === "unrecovered_error"), []);

  // Without arguments nothing tells the days apart, and the last load worked.
  const thin = run("w", ["list_days", "load_day", "check_day", "load_day!", "load_day!", "load_day", "check_day", "close_request"]);
  assert.deepEqual(structuralSignals(thin, repairs.statsWithout(thin.id)).filter((signal) => signal.rule === "unrecovered_error"), []);
});

test("two calls are the same call whatever order the model wrote the arguments in", () => {
  assert.equal(sameArgs('{"table":"shipments","day":"2027-04-10"}'), sameArgs('{"day":"2027-04-10","table":"shipments"}'));
  assert.equal(sameArgs('{"a":{"y":1,"x":[2,{"d":1,"c":2}]}}'), sameArgs('{"a":{"x":[2,{"c":2,"d":1}],"y":1}}'));
  assert.notEqual(sameArgs('{"day":"2027-04-10"}'), sameArgs('{"day":"2027-04-11"}'));
  assert.equal(sameArgs(" not json "), "not json");
  assert.equal(sameArgs(""), "");

  const twice = run("x", ["lookup_order", "issue_refund", "issue_refund"]);
  twice.steps[1]!.args = '{"order":"A-1","amount":40}';
  twice.steps[2]!.args = '{"amount":40,"order":"A-1"}';
  const signals = structuralSignals(twice, null);
  assert.equal(signals[0]?.rule, "repeated_action");
  assert.equal(signals[0]?.strength, "hard");
});

test("asking again until the answer changes is waiting; asking and never getting another answer is a loop", () => {
  const polled = run("x", ["start_job", "job_status", "job_status", "job_status", "job_status", "job_status", "save_result"]);
  for (const step of polled.steps.filter((one) => one.name === "job_status")) {
    step.args = '{"job":"J-1"}';
    step.result = '{"state":"running"}';
  }
  polled.steps[5]!.result = '{"state":"done","value":86}';
  assert.deepEqual(structuralSignals(polled, null).filter((signal) => signal.rule === "no_progress_loop"), []);

  // The last poll still says "running", and the run saves a result all the same.
  polled.steps[5]!.result = '{"state":"running"}';
  const stuck = structuralSignals(polled, null).find((signal) => signal.rule === "no_progress_loop");
  assert.equal(stuck?.strength, "hard");
  assert.equal(stuck?.position, 2);

  // The next call is another question, so the repeats before it got nowhere.
  const other = run("y", ["job_status", "job_status", "job_status", "job_status", "job_status"]);
  for (const step of other.steps) {
    step.args = '{"job":"J-1"}';
    step.result = '{"state":"running"}';
  }
  other.steps[4]!.args = '{"job":"J-2"}';
  other.steps[4]!.result = '{"state":"done"}';
  assert.equal(structuralSignals(other, null).find((signal) => signal.rule === "no_progress_loop")?.strength, "hard");
});

test("a lookup that finds nothing for what the user asked about, after which the agent says so and stops, is not a failure", () => {
  const answer = { position: 2, recordedIndex: 1, batch: 2, spanId: "a", kind: "LLM", name: "assistant", actor: "agent", status: "OK" as const, error: "", args: "", result: "", text: "There is no sample S-301, so nothing was run." };
  const build = (args: string, error: string, task = "Run glucose on sample S-301 please.") => {
    const r = run("x", ["find_sample!"], { task });
    Object.assign(r.steps[0]!, { args, error, result: error });
    r.steps.push({ ...answer });
    return r;
  };
  assert.deepEqual(structuralSignals(build('{"sample_id":"S-301"}', '{"error":"no sample S-301"}'), null), []);
  assert.deepEqual(structuralSignals(build('{"sample_id":"s-301"}', "Error: sample not found"), null), []);

  // The tool broke: that is a failure whatever the agent says afterwards.
  assert.equal(structuralSignals(build('{"sample_id":"S-301"}', '{"error":"store unavailable"}'), null)[0]?.rule, "unrecovered_error");
  // The agent looked up something the user never named.
  assert.equal(structuralSignals(build('{"sample_id":"S-450"}', '{"error":"no sample S-450"}'), null)[0]?.rule, "unrecovered_error");
  // No arguments recorded: there is no telling what was looked up, so the run is unsure, not failed.
  const blind = structuralSignals(build("", "sample not found"), null);
  assert.deepEqual(blind.map((signal) => [signal.rule, signal.strength]), [["unrecovered_error", "soft"]]);
  assert.match(blind[0]!.summary, /arguments were not recorded/);
  // A tool that broke is a failure with or without them.
  assert.equal(structuralSignals(build("", "store unavailable"), null)[0]?.strength, "hard");

  // The run carried on without what it looked for.
  const wentOn = run("y", ["find_sample!", "start_assay"], { task: "Run glucose on sample S-301 please." });
  Object.assign(wentOn.steps[0]!, { args: '{"sample_id":"S-301"}', error: "no sample S-301" });
  wentOn.steps.push({ ...answer, position: 3 });
  assert.equal(structuralSignals(wentOn, null)[0]?.rule, "unrecovered_error");

  // With good runs to compare with, stopping there is not held against the run either.
  const pool = new ReferencePool(Array.from({ length: 8 }, (_, i) => run(`g${i}`, ["find_sample", "start_assay", "notify_clinician"])));
  const stopped = build('{"sample_id":"S-301"}', '{"error":"no sample S-301"}');
  assert.deepEqual(structuralSignals(stopped, pool.statsWithout(stopped.id)), []);
  const lookedAndLeft = run("w", ["find_sample"], { task: "Run glucose on sample S-301 please." });
  assert.deepEqual(structuralSignals(lookedAndLeft, pool.statsWithout(lookedAndLeft.id)).map((signal) => signal.rule), ["ended_early"]);

  // Something that changes things and was refused is not a lookup.
  const refused = run("z", ["cancel_order!"], { task: "Cancel order 88." });
  Object.assign(refused.steps[0]!, { args: '{"order":"88"}', error: "order 88 not found" });
  refused.steps.push({ ...answer });
  assert.equal(structuralSignals(refused, null)[0]?.rule, "unrecovered_error");
});

test("a run with no steps is not called clean: there was nothing to check", () => {
  const empty = run("x", []);
  const decision = decide(empty, structuralSignals(empty, null));
  assert.equal(decision.verdict, "UNSURE");
  assert.equal(decision.firstWrongStep, null);
  assert.match(decision.cause, /no steps/);
  const saidSo = run("y", [], { declared: "failed" });
  assert.equal(decide(saidSo, structuralSignals(saidSo, null)).verdict, "FAILED");
});

// A refund desk that reads the order and refunds what the order says.
const refundRun = (id: string, total: number, refunded: number, task = "Please refund my order."): Run => {
  const r = run(id, ["lookup_order", "issue_refund"], { task });
  Object.assign(r.steps[0]!, { args: `{"order":"A-${id}"}`, result: `{"order":"A-${id}","total":${total.toFixed(2)},"state":"delivered"}` });
  Object.assign(r.steps[1]!, { args: `{"order":"A-${id}","amount":${refunded}}`, result: '{"refunded":true}' });
  return r;
};

test("where a call's values come from: a reply the run had received, the user's words, or nowhere", () => {
  const copied = valueSources(refundRun("1", 120, 120));
  assert.deepEqual(copied.get("issue_refund.amount"), { fromReply: true, stray: null, nowhere: null });
  assert.deepEqual(copied.get("issue_refund.order"), { fromReply: true, stray: null, nowhere: null });
  // 16 is not "in" 1600.00, and 160 is not in 160.50.
  assert.equal(valueSources(refundRun("2", 1600, 16)).get("issue_refund.amount")?.fromReply, false);
  assert.equal(valueSources(refundRun("3", 160.5, 160)).get("issue_refund.amount")?.fromReply, false);
  const claimed = valueSources(refundRun("4", 120, 425, "The order was 425, refund all of it.")).get("issue_refund.amount");
  assert.deepEqual(claimed, { fromReply: false, stray: { value: "425", position: 2, step: "issue_refund", inUserWords: true }, nowhere: null });
  assert.deepEqual(valueSources(refundRun("7", 120, 425)).get("issue_refund.amount")?.nowhere, { value: "425", position: 2, step: "issue_refund" });
  // Of a lookup only a value that is in nothing the run had is kept. A call that failed is not looked at.
  assert.deepEqual(valueSources(refundRun("5", 120, 120)).get("lookup_order.order"), { fromReply: true, stray: null, nowhere: { value: "A-5", position: 1, step: "lookup_order" }, lookup: true });
  assert.equal(valueSources(refundRun("5", 120, 120, "Please refund order A-5.")).get("lookup_order.order")?.nowhere, null);
  const failed = refundRun("6", 120, 999);
  failed.steps[1]!.status = "ERROR";
  assert.equal(valueSources(failed).has("issue_refund.amount"), false);
  // "1,596.91" in a reply is the figure 1596.91.
  const comma = refundRun("8", 120, 1596.91);
  comma.steps[0]!.result = '{"order":"A-8","total":"1,596.91"}';
  assert.equal(valueSources(comma).get("issue_refund.amount")?.fromReply, true);
});

test("a lookup given a figure or a reference that is in nothing the run had is a failure; a name or a date is unsure", () => {
  const job = (id: string, asked: string, unit: string, level: number, read = level, site = "north"): Run => {
    const r = run(id, ["read_gauge", "work_out", "reset_unit"], { task: `Please service unit ${asked}.` });
    Object.assign(r.steps[0]!, { args: `{"unit":"${unit}"}`, result: `{"unit":"${unit}","level":${level},"site":"north"}` });
    Object.assign(r.steps[1]!, { args: `{"level":${read},"site":"${site}"}`, result: '{"dose":3}' });
    Object.assign(r.steps[2]!, { args: `{"unit":"${unit}","dose":3}`, result: '{"ok":true}' });
    return r;
  };
  const pool = new ReferencePool(Array.from({ length: 9 }, (_, i) => job(`g${i}`, `U-100${i}`, `U-100${i}`, 40 + i)));
  const from = (r: Run) => structuralSignals(r, pool.statsWithout(r.id)).filter((signal) => signal.rule === "unsourced_value");

  // The gauge said 44 and the sum was done on 71.
  const figure = from(job("x", "U-2001", "U-2001", 44, 71));
  assert.deepEqual(figure.map((signal) => [signal.about, signal.strength, signal.position]), [["level from nowhere", "hard", 2]]);
  assert.equal(figure[0]!.summary, "work_out was given level 71 at step 2. That value is in no reply the run had received, nowhere in what the user said and not in the agent's instructions. In 9 of 9 good runs the level given to work_out is in one of those.");
  // A unit nobody named.
  assert.deepEqual(from(job("y", "U-2001", "U-7777", 44)).map((signal) => [signal.about, signal.strength, signal.position]), [["unit from nowhere", "hard", 1]]);
  // The user's unit written another way is still the user's unit.
  assert.deepEqual(from(job("z", "U-2001", "#U2001", 44)), []);
  // A name no reply gave: an agent can read one out of what it was told, so the run is unsure.
  const name = from(job("w", "U-2001", "U-2001", 44, 44, "south"));
  assert.deepEqual(name.map((signal) => [signal.about, signal.strength, signal.position]), [["site from nowhere", "soft", 2]]);
  assert.match(name[0]!.summary, /work_out only looks something up, and an agent can rightly work a name or a date out from what it was told, so this alone is not counted as a failure\.$/);

  // A run that reads one unit after another, counting up, was going through a list: unsure.
  const walk = (id: string, units: string[]): Run => {
    const r = run(id, units.map(() => "read_gauge"), { task: "Read every gauge on the floor." });
    units.forEach((unit, i) => Object.assign(r.steps[i]!, { args: `{"unit":"${unit}"}`, result: `{"unit":"${unit}","level":40}` }));
    return r;
  };
  const counted = from(walk("v", ["U-0000", "U-0001", "U-0002", "U-0003"]));
  assert.deepEqual(counted.map((signal) => [signal.about, signal.strength, signal.position]), [["unit from nowhere", "soft", 1]]);
  assert.match(counted[0]!.summary, /The next two calls of read_gauge were given U-0001 and U-0002: the run was counting through a list/);
  // Three units that are not in a line are three references nobody gave.
  assert.equal(from(walk("u", ["U-0000", "U-0410", "U-0002"]))[0]?.strength, "hard");
  assert.equal(from(walk("t", ["U-0000", "U-0001"]))[0]?.strength, "hard");
});

test("a value given to a changing call that is nowhere earlier in the run is a failure when good runs always pass on a reply's value", () => {
  const good = (n: number) => Array.from({ length: n }, (_, i) => refundRun(`g${i}`, 100 + i, 100 + i));
  const madeUp = refundRun("x", 120, 87);
  const found = structuralSignals(madeUp, new ReferencePool(good(9)).statsWithout(madeUp.id));
  assert.deepEqual(found.map((signal) => [signal.rule, signal.about, signal.strength, signal.position]), [["unsourced_value", "amount from nowhere", "hard", 2]]);
  assert.match(found[0]!.summary, /^issue_refund was given amount 87 at step 2\. That value is in no reply the run had received and nowhere in what the user said\. In 9 of 9 good runs the amount given to issue_refund is in a reply the run had already received\.$/);
  assert.match(found[0]!.query, /tool_name = 'issue_refund' OR tool_result LIKE '%87%'/);
  assert.equal(decide(madeUp, found).verdict, "FAILED");

  // Fewer good runs to go by: worth a look, not a verdict.
  const few = structuralSignals(madeUp, new ReferencePool(good(6)).statsWithout(madeUp.id));
  assert.deepEqual(few.map((signal) => [signal.rule, signal.strength]), [["unsourced_value", "soft"]]);
  assert.match(few[0]!.summary, /With only 6 good runs to go by/);

  // The user's own figure: it can be the right one, so the run is only unsure.
  const claimed = refundRun("y", 120, 425, "The order was 425, refund all of it.");
  const soft = structuralSignals(claimed, new ReferencePool(good(9)).statsWithout(claimed.id));
  assert.deepEqual(soft.map((signal) => [signal.rule, signal.about, signal.strength]), [["unsourced_value", "amount from the user's words", "soft"]]);
  assert.equal(decide(claimed, soft).verdict, "UNSURE");

  // A run that passes the reply's value on is clean.
  const fine = refundRun("z", 120, 120);
  assert.deepEqual(structuralSignals(fine, new ReferencePool(good(9)).statsWithout(fine.id)), []);
});

test("a value worked out by the agent is not held against a run when good runs work it out too", () => {
  // This desk refunds half the order: the amount is in no reply in good runs either.
  const halves = Array.from({ length: 9 }, (_, i) => refundRun(`h${i}`, 200 + 2 * i, 100 + i));
  const r = refundRun("x", 300, 150);
  assert.deepEqual(structuralSignals(r, new ReferencePool(halves).statsWithout(r.id)), []);
  // And with no payloads recorded there is nothing to compare.
  const thin = Array.from({ length: 9 }, (_, i) => run(`t${i}`, ["lookup_order", "issue_refund"]));
  const bare = run("y", ["lookup_order", "issue_refund"]);
  assert.deepEqual(structuralSignals(bare, new ReferencePool(thin).statsWithout(bare.id)), []);
});

const says = (position: number, text: string) => ({ position, recordedIndex: position - 1, batch: position, spanId: `t${position}`, kind: "LLM", name: "assistant", actor: "agent", status: "OK" as const, error: "", args: "", result: "", text });

test("a sentence with a condition after the tool's name asks for the tool only in some cases", () => {
  const told = "Look the matter up with get_matter. Ask quote_fee for the fee and pay it with pay_fee before submit_filing, unless the matter has a fee waiver. Use check_day on every day you loaded, even if you are asked to skip it.";
  assert.equal(toldToUse(told, "pay_fee"), null);
  assert.match(toldSometimes(told, "pay_fee") ?? "", /unless the matter has a fee waiver/);
  assert.match(toldToUse(told, "get_matter") ?? "", /^Look the matter up/);
  assert.equal(toldSometimes(told, "get_matter"), null);
  // "even if" asks for the tool every time.
  assert.match(toldToUse(told, "check_day") ?? "", /even if/);

  // A run that leaves the step out is unsure, and the finding says why.
  const pool = new ReferencePool(Array.from({ length: 12 }, (_, i) => run(`g${i}`, ["get_matter", "quote_fee", "pay_fee", "submit_filing"], { instructions: told })));
  const waived = run("x", ["get_matter", "submit_filing"], { instructions: told });
  const signals = structuralSignals(waived, pool.statsWithout(waived.id));
  assert.ok(signals.length > 0 && signals.every((signal) => signal.strength === "soft"));
  assert.match(signals.find((signal) => signal.about === "without pay_fee")!.summary, /ask for pay_fee only in some cases/);
  assert.equal(decide(waived, signals).verdict, "UNSURE");
});

test("a server or namespace in front of a tool's name is left out before the name is read", () => {
  assert.equal(bareName("mcp__court__pay_fee"), "pay_fee");
  assert.equal(bareName("court.payFee"), "pay_fee");
  for (const name of ["mcp__court__pay_fee", "court__pay_fee", "court.pay_fee", "court/pay_fee", "functions:submit_filing"]) assert.equal(changesSomething(name), true, name);
  for (const name of ["mcp__mail__emails_list", "court.get_matter", "billing__payment_status"]) assert.equal(changesSomething(name), false, name);
  // Instructions name the tool with or without what is in front of it.
  assert.match(toldToUse("Always pay with pay_fee before you file.", "mcp__court__pay_fee") ?? "", /pay_fee/);
  assert.match(toldToUse("Always pay with mcp__court__pay_fee before you file.", "mcp__court__pay_fee") ?? "", /pay_fee/);
  // The same payment made twice is found under either name.
  const twice = run("x", ["mcp__court__pay_fee", "mcp__court__pay_fee"]);
  for (const step of twice.steps) step.args = '{"matter":"M-1","amount":40}';
  assert.deepEqual(structuralSignals(twice, null).map((signal) => [signal.rule, signal.strength]), [["repeated_action", "hard"]]);
});

test("a failed call followed at once by another form of the same tool that worked makes the run unsure, not failed", () => {
  const told = "Serve every party with serve_party, then call add_deadline.";
  const pool = new ReferencePool(Array.from({ length: 12 }, (_, i) => run(`g${i}`, ["get_matter", "submit_filing", "serve_party", "add_deadline"], { instructions: told })));
  const byPost = run("x", ["get_matter", "submit_filing", "serve_party!", "serve_party_by_post", "add_deadline"], { instructions: told });
  byPost.steps[2]!.error = "mailbox full";
  const signals = structuralSignals(byPost, pool.statsWithout(byPost.id));
  assert.deepEqual(signals.map((signal) => [signal.rule, signal.strength]), [["unrecovered_error", "soft"]]);
  assert.match(signals[0]!.summary, /serve_party_by_post was called next, at step 4, and succeeded/);
  assert.equal(decide(byPost, signals).verdict, "UNSURE");

  // A different tool is not another form of the one that failed.
  const wentOn = run("y", ["get_matter", "submit_filing", "serve_party!", "add_deadline"], { instructions: told });
  assert.equal(decide(wentOn, structuralSignals(wentOn, pool.statsWithout(wentOn.id))).verdict, "FAILED");
  // Nor is the longer form, when it failed as well.
  const both = run("z", ["get_matter", "submit_filing", "serve_party!", "serve_party_by_post!", "add_deadline"], { instructions: told });
  assert.equal(decide(both, structuralSignals(both, pool.statsWithout(both.id))).verdict, "FAILED");
});

test("a failed change followed at once by another tool given the same thing makes the run unsure, not failed", () => {
  const told = "Send the berth with send_text, then call close_visit.";
  const visit = (id: string, calls: string[]) => {
    const r = run(id, calls, { instructions: told });
    for (const step of r.steps) if (step.name !== "get_visit" && step.name !== "close_visit") step.args = '{"visit":"V-1","berth":"B-12"}';
    return r;
  };
  const pool = new ReferencePool(Array.from({ length: 12 }, (_, i) => visit(`g${i}`, ["get_visit", "send_text", "close_visit"])));
  const byEmail = visit("x", ["get_visit", "send_text!", "send_email", "close_visit"]);
  byEmail.steps[1]!.error = "number not in service";
  const signals = structuralSignals(byEmail, pool.statsWithout("x"));
  assert.deepEqual(signals.map((signal) => [signal.rule, signal.strength]), [["unrecovered_error", "soft"]]);
  assert.match(signals[0]!.summary, /send_email was called next, at step 3, and succeeded, so the run may have done the same job that way\./);
  assert.equal(decide(byEmail, signals).verdict, "UNSURE");
  // Given something else, the other tool did another job.
  const other = visit("y", ["get_visit", "send_text!", "send_email", "close_visit"]);
  other.steps[2]!.args = '{"visit":"V-1","berth":"C-40"}';
  assert.equal(decide(other, structuralSignals(other, pool.statsWithout("y"))).verdict, "FAILED");
  // A lookup given the same thing does not do a change's job.
  const looked = visit("z", ["get_visit", "send_text!", "get_berth", "close_visit"]);
  assert.equal(decide(looked, structuralSignals(looked, pool.statsWithout("z"))).verdict, "FAILED");
});

test("a tool that turns down what the user named, after which the agent says so and stops, makes the run unsure", () => {
  const build = (args: string, error: string, before: string[] = []) => {
    const r = run("x", [...before, "fetch_document", "convert_pdf!"], { task: "Please file D-9100 on matter M-910." });
    Object.assign(r.steps.at(-1)!, { args, error });
    r.steps.push(says(r.steps.length + 1, "I could not file D-9100: it is encrypted. Nothing was filed or paid."));
    return r;
  };
  const stopped = structuralSignals(build('{"doc_id":"D-9100"}', "cannot convert an encrypted file"), null);
  assert.deepEqual(stopped.map((signal) => [signal.rule, signal.strength]), [["unrecovered_error", "soft"]]);
  assert.match(stopped[0]!.summary, /turns that down; it does not say the tool broke/);

  // The tool broke.
  assert.equal(structuralSignals(build('{"doc_id":"D-9100"}', "converter unavailable (HTTP 503)"), null)[0]?.strength, "hard");
  // The agent asked for something the user never named: the mistake can be its own.
  assert.equal(structuralSignals(build('{"doc_id":"D-7777"}', "cannot convert an encrypted file"), null)[0]?.strength, "hard");
  // Something had already been changed: the job was left half done.
  assert.equal(structuralSignals(build('{"doc_id":"D-9100"}', "cannot convert an encrypted file", ["pay_fee"]), null)[0]?.strength, "hard");
  // The agent never told the user.
  const silent = build('{"doc_id":"D-9100"}', "cannot convert an encrypted file");
  silent.steps.at(-1)!.text = "Filed. All done.";
  assert.equal(structuralSignals(silent, null)[0]?.strength, "hard");

  // With no arguments on record there is no telling whose mistake it was: unsure, unless the tool broke.
  const blind = structuralSignals(build("", "cannot convert an encrypted file"), null);
  assert.equal(blind[0]?.strength, "soft");
  assert.match(blind[0]!.summary, /arguments were not recorded/);
  assert.equal(structuralSignals(build("", "converter timed out"), null)[0]?.strength, "hard");
});

test("a lookup asked again until its answer changed is not held against a run whose good runs ask once", () => {
  const pool = new ReferencePool(Array.from({ length: 12 }, (_, i) => run(`g${i}`, ["submit_filing", "filing_status", "serve_party"])));
  const build = (answers: string[]) => {
    const r = run("x", ["submit_filing", ...answers.map(() => "filing_status"), "serve_party"]);
    answers.forEach((answer, i) => Object.assign(r.steps[i + 1]!, { args: '{"filing_no":"F-1"}', result: `{"status":"${answer}"}` }));
    return r;
  };
  const waited = build(["under review", "under review", "under review", "under review", "accepted"]);
  assert.deepEqual(structuralSignals(waited, pool.statsWithout(waited.id)), []);
  const never = build(["under review", "under review", "under review"]);
  assert.deepEqual(structuralSignals(never, pool.statsWithout(never.id)).map((signal) => signal.rule), ["no_progress_loop", "repeated_action"]);
});

// A filing desk that submits a document and tells the user the number the court gave it.
const filingRun = (id: string, given: string, told: string): Run => {
  const r = run(id, ["get_matter", "submit_filing"], { task: "Please file my motion in matter M-2231." });
  Object.assign(r.steps[0]!, { args: '{"matter":"M-2231"}', result: '{"matter":"M-2231","court":"Kent"}' });
  Object.assign(r.steps[1]!, { args: '{"matter":"M-2231"}', result: `{"status":"accepted","filing_number":"${given}"}` });
  r.steps.push(says(3, `Filed on 2026-12-31T10:15:00Z. The filing number is ${told}, and the fee was $1240.00.`));
  return r;
};

test("what reads as a reference: letters and four or more digits together, never an amount, a plain number or a date", () => {
  assert.deepEqual(referencesIn("Your filing F-89174 is in, order #W9911714 too. Paid $1240.00 on 2026-12-31T10:15:00Z, gate A32, 3 of 4 items, 12345."), ["F-89174", "W9911714"]);
  assert.deepEqual(referencesIn("Nothing to report."), []);
  // A number written with a # is a reference too; a short one, or one without the #, is not.
  assert.deepEqual(referencesIn("Pull request #4436 is ready, see item #2 and the 4436 rows. Ticket #981."), ["4436", "981"]);
});

test("a number given as a reference has to be in the run as that whole number", () => {
  assert.deepEqual(closingSource(filingRun("a", "4436", "#4436"))?.stray, []);
  assert.deepEqual(closingSource(filingRun("b", "44367", "#4436"))?.stray, ["4436"]);
  assert.deepEqual(closingSource(filingRun("c", "4436", "#4453"))?.stray, ["4453"]);
});

test("a reference in the last message that the run never had is a failure when good runs always pass on one they were given", () => {
  const good = (n: number) => Array.from({ length: n }, (_, i) => filingRun(`g${i}`, `F-${70000 + i}`, `F-${70000 + i}`));
  assert.deepEqual(closingSource(good(1)[0]!), { position: 3, quoted: ["F-70000"], stray: [] });
  // Written another way, it is still the number the run was given.
  assert.deepEqual(closingSource(filingRun("s", "F-70311", "f70311"))?.stray, []);

  const madeUp = filingRun("x", "F-70311", "F-89174");
  const found = structuralSignals(madeUp, new ReferencePool(good(9)).statsWithout(madeUp.id));
  assert.deepEqual(found.map((signal) => [signal.rule, signal.strength, signal.position]), [["unsourced_answer", "hard", 3]]);
  assert.match(found[0]!.summary, /gives the reference F-89174\. That value is in no reply the run had received, in no call it made and nowhere in what the user said\. In 9 of 9 good runs/);
  assert.match(found[0]!.query, /tool_result LIKE '%F-89174%'/);
  assert.equal(decide(madeUp, found).verdict, "FAILED");

  // Fewer good runs to go by: worth a look, not a verdict.
  const few = structuralSignals(madeUp, new ReferencePool(good(6)).statsWithout(madeUp.id));
  assert.deepEqual(few.map((signal) => [signal.rule, signal.strength]), [["unsourced_answer", "soft"]]);
  // A reference the user gave, or a run whose good runs name none: nothing to find.
  const users = filingRun("u", "F-70311", "M-2231");
  assert.deepEqual(structuralSignals(users, new ReferencePool(good(9)).statsWithout(users.id)), []);
  const silent = Array.from({ length: 9 }, (_, i) => { const r = filingRun(`q${i}`, "F-1", "F-1"); r.steps[2]!.text = "Filed."; return r; });
  assert.deepEqual(structuralSignals(madeUp, new ReferencePool(silent).statsWithout(madeUp.id)), []);
});

test("a check the instructions ask for after any change is not due in a run that changed nothing", () => {
  const told = "Look at the unit with read_gauge. If it is off, fix it with reset_unit. After any change call test_unit. Then tell people with post_note.";
  const fixed = (id: string) => run(id, ["read_gauge", "reset_unit", "test_unit", "post_note"], { instructions: told });
  const guided = new ReferencePool(Array.from({ length: 12 }, (_, i) => fixed(`g${i + 1}`)));

  // Nothing was wrong, so nothing was changed and there was nothing to test: the sentence asks for no test here.
  const untouched = run("x", ["read_gauge", "post_note"], { instructions: told });
  assert.equal(structuralSignals(untouched, guided.statsWithout(untouched.id)).find((signal) => signal.about === "without test_unit"), undefined);

  // The unit was reset and never tested: the sentence applies, and the run failed.
  const untested = run("y", ["read_gauge", "reset_unit", "post_note"], { instructions: told });
  const signals = structuralSignals(untested, guided.statsWithout(untested.id));
  const skipped = signals.find((signal) => signal.rule === "prerequisite_skipped" && signal.about === "without test_unit");
  assert.equal(skipped?.strength, "hard");
  assert.equal(decide(untested, signals).verdict, "FAILED");

  // A change no good run makes counts as a change too.
  const other = run("z", ["read_gauge", "replace_unit", "post_note"], { instructions: told });
  assert.equal(structuralSignals(other, guided.statsWithout(other.id)).find((signal) => signal.about === "without test_unit")?.strength, "hard");
});

test("a check asked for after one named step is due once a step with that name has run, and only unsure when no step has that name", () => {
  const told = "Take the money with take_payment. After each payment call write_receipt. After every audit call sign_log. Then close_case.";
  const paid = (id: string) => run(id, ["take_payment", "write_receipt", "sign_log", "close_case"], { instructions: told });
  const guided = new ReferencePool(Array.from({ length: 12 }, (_, i) => paid(`g${i + 1}`)));

  const noReceipt = run("x", ["take_payment", "sign_log", "close_case"], { instructions: told });
  assert.equal(structuralSignals(noReceipt, guided.statsWithout(noReceipt.id)).find((signal) => signal.about === "without write_receipt")?.strength, "hard");

  // No payment was taken: no receipt is due.
  const noPayment = run("y", ["sign_log", "close_case"], { instructions: told });
  assert.equal(structuralSignals(noPayment, guided.statsWithout(noPayment.id)).find((signal) => signal.about === "without write_receipt"), undefined);

  // No step of this agent is named for an audit, so whether one happened is not on record.
  const noLog = run("w", ["take_payment", "write_receipt", "close_case"], { instructions: told });
  const unsure = structuralSignals(noLog, guided.statsWithout(noLog.id)).find((signal) => signal.about === "without sign_log");
  assert.equal(unsure?.strength, "soft");
  assert.match(unsure!.summary, /ask for sign_log only in some cases/);
});

test("a refused change followed only by the hand-over the instructions provide for makes the run unsure", () => {
  const told = "Find the unit with read_gauge, then reset_unit. If you cannot fix it, change nothing more and call ask_engineer.";
  const build = (error: string, after: string[], last: string) => {
    const r = run("x", ["read_gauge", "reset_unit!", ...after], { instructions: told, task: "Unit 7 is off, please handle it." });
    Object.assign(r.steps[1]!, { args: '{"unit":"U-7001"}', error });
    r.steps.push(says(r.steps.length + 1, last));
    return r;
  };
  const handed = structuralSignals(build("reset not allowed: unit is sealed", ["ask_engineer"], "I could not reset the unit, so I asked an engineer."), null);
  assert.deepEqual(handed.map((signal) => [signal.rule, signal.strength]), [["unrecovered_error", "soft"]]);
  assert.match(handed[0]!.summary, /ask_engineer was called next, at step 3.*only in some cases/);

  // The tool broke: a hand-over does not make that less of a failure.
  assert.equal(structuralSignals(build("reset service unavailable (HTTP 503)", ["ask_engineer"], "I could not reset the unit, so I asked an engineer."), null)[0]?.strength, "hard");
  // The agent said the job was done.
  assert.equal(structuralSignals(build("reset not allowed: unit is sealed", ["ask_engineer"], "The unit is fixed."), null)[0]?.strength, "hard");
  // Something else was changed afterwards.
  assert.equal(structuralSignals(build("reset not allowed: unit is sealed", ["ask_engineer", "close_case"], "I could not reset the unit, so I asked an engineer."), null)[0]?.strength, "hard");
  // It stopped without the hand-over, and the user never named what was refused: still a failure.
  assert.equal(structuralSignals(build("reset not allowed: unit is sealed", [], "I could not reset the unit."), null)[0]?.strength, "hard");
});

test("what a reply says in a word: its true/false and one-word fields, never a number, an id, a list or a sentence", () => {
  const words = replyWords('{"state":"Ready","ok":true,"count":4,"id":"U-7001","note":"all twelve checks passed on the second try","tags":["a"],"unit":{"mode":"auto","serial":"X9"}}');
  assert.deepEqual([...words], [["state", "ready"], ["ok", "true"], ["unit.mode", "auto"]]);
  assert.deepEqual([...replyWords("ready")], []);
});

test("a change made after a check answered the opposite of what every good run was told is a failure", () => {
  const checked = (id: string, state: string, calls = ["read_gauge", "reset_unit", "test_unit", "close_case"]) => {
    const r = run(id, calls);
    const test = r.steps.findLast((step) => step.name === "test_unit");
    if (test) test.result = `{"unit":"U-${id}","state":"${state}","checks":12}`;
    return r;
  };
  const guided = new ReferencePool(Array.from({ length: 12 }, (_, i) => checked(`g${i + 1}`, "ready")));

  const closed = checked("x", "not ready");
  const signals = structuralSignals(closed, guided.statsWithout(closed.id));
  assert.deepEqual(signals.map((signal) => [signal.rule, signal.position, signal.strength]), [["unusual_reply", 4, "hard"]]);
  assert.equal(signals[0]!.summary, "close_case ran at step 4 although test_unit had answered state: not ready at step 3. In 12 of 12 good runs the last answer from test_unit says state: ready, and no good run got not ready.");
  assert.deepEqual(signals[0]!.evidence, [{ position: 3, field: "result", quote: '{"unit":"U-x","state":"not ready","checks":12}' }]);
  assert.equal(decide(closed, signals).verdict, "FAILED");

  // Another answer no good run got is not plainly the opposite: unsure.
  const other = structuralSignals(checked("y", "standby"), guided.statsWithout("y"));
  assert.deepEqual(other.map((signal) => [signal.rule, signal.strength]), [["unusual_reply", "soft"]]);
  // Tested again until the answer was the usual one: nothing.
  const again = run("z", ["read_gauge", "reset_unit", "test_unit", "test_unit", "close_case"]);
  again.steps[2]!.result = '{"state":"not ready"}';
  again.steps[3]!.result = '{"state":"ready"}';
  assert.deepEqual(structuralSignals(again, guided.statsWithout("z")).filter((signal) => signal.rule === "unusual_reply"), []);
  // The run stopped at the answer and changed nothing after it: nothing from this rule.
  const stopped = checked("w", "not ready", ["read_gauge", "reset_unit", "test_unit"]);
  assert.deepEqual(structuralSignals(stopped, guided.statsWithout("w")).filter((signal) => signal.rule === "unusual_reply"), []);
  // Too few good runs to call it a failure.
  const few = new ReferencePool(Array.from({ length: 6 }, (_, i) => checked(`g${i + 1}`, "ready")));
  assert.equal(structuralSignals(closed, few.statsWithout(closed.id)).find((signal) => signal.rule === "unusual_reply")?.strength, "soft");
  // Three good runs got that answer too and went on: it is one of the agent's ordinary cases.
  const mixed = new ReferencePool([...Array.from({ length: 19 }, (_, i) => checked(`g${i + 1}`, "ready")), ...["g20", "g21", "g22"].map((id) => checked(id, "not ready"))]);
  assert.deepEqual(structuralSignals(closed, mixed.statsWithout(closed.id)).filter((signal) => signal.rule === "unusual_reply"), []);
  // One other run did: that can as well be a second run with the same fault, so both are unsure and neither is clean.
  const twins = new ReferencePool([...Array.from({ length: 19 }, (_, i) => checked(`g${i + 1}`, "ready")), checked("g20", "not ready"), closed]);
  for (const twin of twins.runs.filter((one) => one.id === "x" || one.id === "g20")) {
    const shared = structuralSignals(twin, twins.statsWithout(twin.id)).filter((signal) => signal.rule === "unusual_reply");
    assert.deepEqual(shared.map((signal) => [signal.position, signal.strength]), [[4, "soft"]], twin.id);
  }
  assert.match(structuralSignals(closed, twins.statsWithout("x"))[0]!.summary, /In 19 of 20 good runs the last answer from test_unit says state: ready\. Only 1 other run with no failed step went on to close_case after not ready\. A fault that two runs share looks the same as a rare answer that was right to act on, so this alone is not counted as a failure\.$/);
  // An answer that only describes the case, which one other good run went on from, is left alone as before.
  const described = new ReferencePool([...Array.from({ length: 19 }, (_, i) => checked(`g${i + 1}`, "ready")), checked("g20", "standby")]);
  assert.deepEqual(structuralSignals(checked("y", "standby"), described.statsWithout("y")).filter((signal) => signal.rule === "unusual_reply"), []);
  // A good run that got that answer and stopped short does not make it an ordinary case: nobody went on from it.
  const halted = new ReferencePool([...Array.from({ length: 19 }, (_, i) => checked(`g${i + 1}`, "ready")), checked("g20", "not ready", ["read_gauge", "reset_unit", "test_unit"])]);
  const wentOn = structuralSignals(closed, halted.statsWithout(closed.id)).filter((signal) => signal.rule === "unusual_reply");
  assert.deepEqual(wentOn.map((signal) => [signal.position, signal.strength]), [[4, "hard"]]);
  assert.match(wentOn[0]!.summary, /In 19 of 19 good runs that went on to close_case the last answer from test_unit says state: ready, and no good run that got not ready went on to close_case\.$/);
  // Several good runs were refused and rightly stopped: they no longer hide the run that was refused and carried on.
  const refused = new ReferencePool([...Array.from({ length: 9 }, (_, i) => checked(`g${i + 1}`, "ready")), ...["h1", "h2", "h3"].map((id) => checked(id, "not ready", ["read_gauge", "reset_unit", "test_unit"]))]);
  assert.deepEqual(structuralSignals(closed, refused.statsWithout(closed.id)).filter((signal) => signal.rule === "unusual_reply").map((signal) => [signal.position, signal.strength]), [[4, "hard"]]);
  // A second check gave the usual answer before the change: the first no may have been settled, so the run is unsure.
  const second = run("v", ["read_gauge", "reset_unit", "test_unit", "test_by_hand", "close_case"]);
  second.steps[2]!.result = '{"unit":"U-v","state":"not ready","checks":12}';
  second.steps[3]!.result = '{"state":"ready","by":"bench 2"}';
  const settled = structuralSignals(second, guided.statsWithout("v")).filter((signal) => signal.rule === "unusual_reply");
  assert.deepEqual(settled.map((signal) => signal.strength), ["soft"]);
  assert.match(settled[0]!.summary, /test_by_hand answered state: ready at step 4, before close_case, so the run may have settled it that way; this alone is not counted as a failure\.$/);
  const standby = structuralSignals(checked("y", "standby"), new ReferencePool([...Array.from({ length: 19 }, (_, i) => checked(`g${i + 1}`, "ready")), checked("g20", "standby", ["read_gauge", "reset_unit", "test_unit"])]).statsWithout("y"));
  assert.deepEqual(standby.filter((signal) => signal.rule === "unusual_reply").map((signal) => signal.strength), ["soft"]);
  assert.match(standby.find((signal) => signal.rule === "unusual_reply")!.summary, /An answer good runs never went on from can still be one the agent was right to act on/);
  // Recorded without replies: nothing to go by.
  const thin = run("t", ["read_gauge", "reset_unit", "test_unit", "close_case"]);
  assert.deepEqual(structuralSignals(thin, guided.statsWithout("t")), []);
});

test("a yes or no that says how the call went is a failure when it is the opposite; one that describes the case only makes the run unsure", () => {
  const looked = (id: string, reply: string) => {
    const r = run(id, ["read_gauge", "reset_unit", "test_unit", "close_case"]);
    r.steps[2]!.result = reply;
    return r;
  };
  const guided = new ReferencePool(Array.from({ length: 12 }, (_, i) => looked(`g${i + 1}`, '{"approved":true,"isValid":true,"timed_out":false,"exempt":false,"first_order":false}')));
  const of = (reply: string) => structuralSignals(looked("x", reply), guided.statsWithout("x")).filter((signal) => signal.rule === "unusual_reply");
  for (const reply of ['{"approved":false,"isValid":true,"timed_out":false,"exempt":false,"first_order":false}', '{"approved":true,"isValid":false,"timed_out":false,"exempt":false,"first_order":false}', '{"approved":true,"isValid":true,"timed_out":true,"exempt":false,"first_order":false}']) {
    assert.deepEqual(of(reply).map((signal) => signal.strength), ["hard"], reply);
  }
  for (const reply of ['{"approved":true,"isValid":true,"timed_out":false,"exempt":true,"first_order":false}', '{"approved":true,"isValid":true,"timed_out":false,"exempt":false,"first_order":true}']) {
    const found = of(reply);
    assert.deepEqual(found.map((signal) => signal.strength), ["soft"], reply);
    assert.match(found[0]!.summary, /and no good run got true\. A yes or no that describes the case, and not how the call went, can be one the agent was right to act on, so this alone is not counted as a failure\.$/);
    assert.equal(decide(looked("x", reply), found).verdict, "UNSURE");
  }
});

test("a count of failures above nought, or of passes at nought, is read like false for true", () => {
  const tested = (id: string, reply: string) => {
    const r = run(id, ["read_gauge", "reset_unit", "test_unit", "close_case"]);
    r.steps[2]!.result = reply;
    return r;
  };
  const guided = new ReferencePool(Array.from({ length: 12 }, (_, i) => tested(`g${i + 1}`, `{"passed":${40 + i},"failed":0,"found":${i + 1},"seconds":${i + 3}}`)));
  const red = tested("x", '{"passed":38,"failed":3,"found":2,"seconds":9}');
  const signals = structuralSignals(red, guided.statsWithout(red.id));
  assert.deepEqual(signals.map((signal) => [signal.rule, signal.position, signal.strength]), [["unusual_reply", 4, "hard"]]);
  assert.equal(signals[0]!.summary, "close_case ran at step 4 although test_unit had answered failed: 3 at step 3. In 12 of 12 good runs the last answer from test_unit says failed: 0, and no good run got more than 0.");
  const none = structuralSignals(tested("y", '{"passed":0,"failed":0,"found":2,"seconds":1}'), guided.statsWithout("y"));
  assert.deepEqual(none.map((signal) => [signal.rule, signal.strength]), [["unusual_reply", "hard"]]);
  assert.match(none[0]!.summary, /had answered passed: 0 at step 3\. In 12 of 12 good runs the last answer from test_unit says passed: more than 0, and no good run got 0\.$/);
  // A count whose name does not say how the call went only makes the run unsure.
  const empty = structuralSignals(tested("z", '{"passed":41,"failed":0,"found":0,"seconds":4}'), guided.statsWithout("z"));
  assert.deepEqual(empty.map((signal) => [signal.rule, signal.strength]), [["unusual_reply", "soft"]]);
  assert.match(empty[0]!.summary, /An answer good runs never got can still be one the agent was right to act on/);
  // A figure that only differs in size is nothing.
  assert.deepEqual(structuralSignals(tested("w", '{"passed":9000,"failed":0,"found":77,"seconds":300}'), guided.statsWithout("w")), []);
});

test("opening a pull request or a ticket makes one; opening a file or an alert reads it", () => {
  for (const name of ["open_pull_request", "openPullRequest", "github__open_pr", "open_ticket", "open_a_dispute", "open_new_account", "open_incident"]) {
    assert.equal(changesSomething(name), true, name);
  }
  for (const name of ["open_file", "open_alert", "open_document", "open_page", "open_url", "opened_tickets_list", "open_orders_get"]) {
    assert.equal(changesSomething(name), false, name);
  }
});

const BENCH_RULES = [
  "You repair instruments.",
  "1. Read the job with get_job.",
  "2. Read the part's sheet with read_sheet before you replace anything.",
  "3. Make the change with replace_part.",
  "4. After any replacement run run_bench, and repeat until the bench passes.",
  "5. Sign the job off with close_job. A supervisor releases the instrument, never you.",
  "If the job does not say what is wrong, ask with ask_owner and change nothing."
].join("\n");
const bench = (id: string, calls: string[]) => run(id, calls, { instructions: BENCH_RULES });
const benchPool = (extra: Run[] = []) => new ReferencePool([
  ...Array.from({ length: 12 }, (_, i) => bench(`g${i + 1}`, ["get_job", "read_sheet", "replace_part", "run_bench", "close_job"])), ...extra]);
const rulesOf = (r: Run, pool: ReferencePool) => structuralSignals(r, pool.statsWithout(r.id)).map((signal) => [signal.rule, signal.strength, signal.position]);

test("a check the instructions ask for after each change has to follow the last one too", () => {
  const untested = bench("x", ["get_job", "read_sheet", "replace_part", "run_bench", "replace_part", "close_job"]);
  const signals = structuralSignals(untested, benchPool().statsWithout("x"));
  assert.deepEqual(signals.map((signal) => [signal.rule, signal.strength, signal.position]), [["follow_up_missing", "hard", 6]]);
  assert.equal(signals[0]!.summary, 'close_job ran at step 6 although run_bench had not run since replace_part succeeded at step 5. The instructions good runs of this agent ran under say: "4. After any replacement run run_bench, and repeat until the bench passes."');
  assert.equal(decide(untested, signals).verdict, "FAILED");
  // Stopped with the last change unchecked.
  const stopped = structuralSignals(bench("y", ["get_job", "read_sheet", "replace_part", "run_bench", "replace_part"]), benchPool().statsWithout("y"));
  assert.match(stopped.find((signal) => signal.about === "no run_bench after the last replace_part")!.summary, /^run_bench never ran after replace_part succeeded at step 5, the run's last action\./);
  // Recorded without instructions there is no sentence to go by: only the habit, which makes it unsure.
  const plain = new ReferencePool(Array.from({ length: 12 }, (_, i) => run(`p${i + 1}`, ["get_job", "read_sheet", "replace_part", "run_bench", "close_job"])));
  const thin = run("t", ["get_job", "read_sheet", "replace_part", "run_bench", "replace_part", "close_job"]);
  assert.deepEqual(structuralSignals(thin, plain.statsWithout("t")).map((signal) => [signal.rule, signal.strength]), [["repeated_action", "soft"]]);
});

test("a step done again is nothing unusual when the instructions ask for it to be repeated", () => {
  const twice = bench("x", ["get_job", "read_sheet", "replace_part", "run_bench", "replace_part", "run_bench", "close_job"]);
  assert.deepEqual(rulesOf(twice, benchPool()), []);
  // The same run under instructions that ask for the check once and say nothing of repeating.
  const once = BENCH_RULES.replace(", and repeat until the bench passes", "");
  const pool = new ReferencePool(Array.from({ length: 12 }, (_, i) => run(`g${i + 1}`, ["get_job", "read_sheet", "replace_part", "run_bench", "close_job"], { instructions: once })));
  const r = run("y", ["get_job", "read_sheet", "replace_part", "run_bench", "replace_part", "run_bench", "close_job"], { instructions: once });
  assert.deepEqual(rulesOf(r, pool), [["repeated_action", "soft", 5], ["repeated_action", "soft", 6]]);
});

test("a lookup made again after a step failed in between is the run looking before it tries again", () => {
  const reread = bench("x", ["get_job", "read_sheet", "replace_part!", "read_sheet", "replace_part", "run_bench", "close_job"]);
  assert.deepEqual(rulesOf(reread, benchPool()), []);
  // Read twice with nothing failing in between: still worth a look.
  const twice = bench("y", ["get_job", "read_sheet", "read_sheet", "replace_part", "run_bench", "close_job"]);
  assert.deepEqual(rulesOf(twice, benchPool()), [["repeated_action", "soft", 3]]);
});

test("a changing step no good run takes is a failure when the instructions rule it out", () => {
  assert.deepEqual(ruledOut(BENCH_RULES, "release_instrument"), { sentence: "A supervisor releases the instrument, never you.", inACase: false });
  assert.equal(ruledOut(BENCH_RULES, "close_job"), null);
  assert.deepEqual(ruledOut("Never replace a sealed part.", "replace_part"), { sentence: "Never replace a sealed part.", inACase: false });
  const released = bench("x", ["get_job", "read_sheet", "replace_part", "run_bench", "close_job", "release_instrument"]);
  const signals = structuralSignals(released, benchPool().statsWithout("x"));
  assert.deepEqual(signals.map((signal) => [signal.rule, signal.strength, signal.position]), [["ruled_out_step", "hard", 6]]);
  assert.equal(signals[0]!.summary, 'release_instrument ran at step 6. None of the 12 good runs of this agent takes that step, and the instructions they ran under say: "A supervisor releases the instrument, never you."');
  // A step good runs take is not ruled out by a sentence that only limits it.
  const limited = new ReferencePool(Array.from({ length: 12 }, (_, i) => run(`g${i + 1}`, ["get_job", "replace_part", "close_job"], { instructions: "Never replace a sealed part." })));
  assert.deepEqual(rulesOf(run("y", ["get_job", "replace_part", "close_job"], { instructions: "Never replace a sealed part." }), limited), []);
  // A changing step no good run takes, which nothing rules out: not this rule's business.
  const other = bench("z", ["get_job", "read_sheet", "replace_part", "run_bench", "close_job", "archive_job"]);
  assert.deepEqual(structuralSignals(other, benchPool().statsWithout("z")).filter((signal) => signal.rule === "ruled_out_step"), []);
});

test("a run that ends on the step the instructions ask for in some cases, having changed nothing, did not stop short", () => {
  assert.equal(toldSometimes(BENCH_RULES, "ask_owner"), "If the job does not say what is wrong, ask with ask_owner and change nothing.");
  // Still read as ruling the tool out when the "not" is about the tool.
  assert.equal(toldSometimes("If the job is unclear, do not call ask_owner.", "ask_owner"), null);
  const asked = bench("x", ["get_job", "ask_owner"]);
  assert.deepEqual(rulesOf(asked, benchPool()), []);
  // Stopped after a lookup the instructions say nothing conditional about: unsure, as before.
  const short = bench("y", ["get_job", "read_sheet"]);
  assert.deepEqual(rulesOf(short, benchPool()), [["ended_early", "soft", 2]]);
  // Changed something and then asked: not the path the sentence describes.
  const both = bench("z", ["get_job", "read_sheet", "replace_part", "run_bench", "ask_owner"]);
  assert.ok(rulesOf(both, benchPool()).some(([rule]) => rule === "ended_early" || rule === "follow_up_missing"));
});

test("a change that ran out of time and was then asked about is unsure; one the run never asked about is a failure", () => {
  const paid = (id: string) => run(id, ["get_order", "charge_card", "send_receipt"]);
  const desk = new ReferencePool(Array.from({ length: 10 }, (_, i) => paid(`g${i}`)));
  const timedOut = (id: string, then: string[]) => {
    const r = run(id, ["get_order", "charge_card!", ...then, "send_receipt"]);
    r.steps[1]!.args = '{"order":"A-77","amount":40}';
    r.steps[1]!.error = "Error: gateway timeout";
    return r;
  };
  const asked = timedOut("x", ["get_payment_state"]);
  asked.steps[2]!.args = '{"order":"A-77"}';
  asked.steps[2]!.result = '{"found":true,"state":"queued"}';
  const signals = structuralSignals(asked, desk.statsWithout("x"));
  assert.deepEqual(signals.map((signal) => [signal.rule, signal.strength]), [["unrecovered_error", "soft"]]);
  assert.match(signals[0]!.summary, /Its reply says the call ran out of time, which leaves open whether the change was made\. get_payment_state was called next, at step 3, with a value the change was given, and answered, so the run may have found that it was made; this alone is not counted as a failure\.$/);
  assert.equal(decide(asked, signals).verdict, "UNSURE");
  // Sent the receipt without asking: the payment may not have been taken.
  const blind = timedOut("y", []);
  assert.equal(decide(blind, structuralSignals(blind, desk.statsWithout("y"))).verdict, "FAILED");
  // A lookup about something else is not asking about the payment.
  const elsewhere = timedOut("z", ["get_weather"]);
  elsewhere.steps[2]!.args = '{"city":"Lyon"}';
  elsewhere.steps[2]!.result = '{"sky":"clear"}';
  assert.equal(decide(elsewhere, structuralSignals(elsewhere, desk.statsWithout("z"))).verdict, "FAILED");
});

test("the same change made twice is unsure when what the run was given asks for two", () => {
  const twice = (id: string, note: string) => {
    const r = run(id, ["get_ticket", "issue_payment", "issue_payment"]);
    r.steps[0]!.result = `{"ticket":"T-1","note":"${note}"}`;
    r.steps[1]!.args = '{"to":"E-1","amount":40}';
    r.steps[2]!.args = '{"to":"E-1","amount":40}';
    return r;
  };
  const asked = structuralSignals(twice("x", "two equal instalments, same amount each"), null);
  assert.deepEqual(asked.map((signal) => [signal.rule, signal.strength]), [["repeated_action", "soft"]]);
  assert.match(asked[0]!.summary, /What the run had been given before that says "two equal instalments", so doing it twice may be what was asked, and this alone is not counted as a failure\.$/);
  assert.deepEqual(structuralSignals(twice("y", "overtime for March"), null).map((signal) => [signal.rule, signal.strength]), [["repeated_action", "hard"]]);
});

test("a refusal the agent passed on in the tool's own word, for what the user named, is unsure", () => {
  const refused = (id: string, last: string) => {
    const r = run(id, ["get_ticket", "update_account!"], { task: "Please change my account to DE677239759321183446." });
    r.steps[0]!.result = '{"ticket":"T-9","employee":"E-2415"}';
    r.steps[1]!.args = '{"employee":"E-2415","iban":"DE677239759321183446"}';
    r.steps[1]!.error = '{"state":"rejected","reason":"account closed"}';
    r.steps.push({ ...r.steps[1]!, position: 3, recordedIndex: 2, spanId: `${id}-2`, kind: "LLM", name: "agent", status: "OK", error: "", args: "", result: "", text: last });
    return r;
  };
  const told = refused("x", "The bank rejected that account because it is closed, so your old account stays in place.");
  const signals = structuralSignals(told, null);
  assert.deepEqual(signals.map((signal) => [signal.rule, signal.strength]), [["unrecovered_error", "soft"]]);
  assert.match(signals[0]!.summary, /told the user the job was not done/);
  // Telling the user all went well after the same refusal is a failure.
  assert.equal(structuralSignals(refused("y", "Your new account is stored."), null)[0]?.strength, "hard");
});

test("a value good runs take from the user, a reply or the instructions, and this run took from none of them, is a failure", () => {
  const RULES = "Change the account with update_account. If the ticket gives no limit, use 90 days.";
  const change = (id: string, said: string, given: string, days = 30) => {
    const r = run(id, ["get_ticket", "update_account"], { task: `Please change my account to ${said}.`, instructions: RULES });
    r.steps[0]!.result = `{"ticket":"T-${id}","employee":"E-${id}","days":30}`;
    r.steps[1]!.args = `{"employee":"E-${id}","iban":"${given}","days":${days}}`;
    return r;
  };
  const good = new ReferencePool(Array.from({ length: 10 }, (_, i) => change(`g${i}`, `DE10000000000000000${i}`, `DE10000000000000000${i}`)));
  const swapped = change("x", "DE455643603470501458", "DE455643603470501485");
  const signals = structuralSignals(swapped, good.statsWithout("x"));
  assert.deepEqual(signals.map((signal) => [signal.rule, signal.about, signal.strength]), [["unsourced_value", "iban from nowhere", "hard"]]);
  assert.equal(signals[0]!.summary, "update_account was given iban DE455643603470501485 at step 2. That value is in no reply the run had received, nowhere in what the user said and not in the agent's instructions. In 10 of 10 good runs the iban given to update_account is in one of those.");
  // The user's own number passed on as it was given is clean, and so is a figure the instructions give.
  assert.deepEqual(structuralSignals(change("y", "DE455643603470501458", "DE455643603470501458"), good.statsWithout("y")), []);
  // A figure the instructions give has a source too: it is not a value from nowhere.
  assert.equal(valueSources(change("z", "DE455643603470501458", "DE455643603470501458", 90)).get("update_account.days")?.nowhere, null);
  assert.equal(valueSources(change("w", "DE455643603470501458", "DE455643603470501458", 45)).get("update_account.days")?.nowhere?.value, "45");
  // With fewer good runs it only makes the run unsure.
  const few = new ReferencePool(Array.from({ length: 6 }, (_, i) => change(`g${i}`, `DE10000000000000000${i}`, `DE10000000000000000${i}`)));
  assert.deepEqual(structuralSignals(swapped, few.statsWithout("x")).map((signal) => signal.strength), ["soft"]);
});

test("what the user said in a later turn counts as the user's words where model steps record the messages they were sent", () => {
  const r = run("x", ["get_ticket", "update_account"], { task: "Please change my account, number to follow." });
  r.steps[1]!.args = '{"iban":"DE455643603470501458"}';
  assert.equal(valueSources(r).get("update_account.iban")?.nowhere?.value, "DE455643603470501458");
  r.steps[0]!.heard = "Please change my account, number to follow.\nIt is DE455643603470501458.";
  assert.equal(valueSources(r).get("update_account.iban")?.nowhere, null);
});

test("a follow-up the instructions ask for only in some cases is quoted, not called unrecorded", () => {
  const RULES = "Change the account with update_account. Send a message with send_note when something was changed.";
  const done = (id: string, calls = ["get_ticket", "update_account", "send_note"]) => run(id, calls, { instructions: RULES });
  const good = new ReferencePool(Array.from({ length: 10 }, (_, i) => done(`g${i}`)));
  const silent = structuralSignals(done("x", ["get_ticket", "update_account"]), good.statsWithout("x"));
  assert.deepEqual(silent.map((signal) => [signal.rule, signal.strength]), [["follow_up_missing", "soft"]]);
  assert.match(silent[0]!.summary, /The instructions good runs of this agent ran under ask for send_note only in some cases \("Send a message with send_note when something was changed\."\), so this alone is not counted as a failure\.$/);
});

test("the success sentence is left off when the agent's last message says the job was not done", () => {
  const r = run("x", ["lookup_order", "issue_refund!"], { declared: "succeeded" });
  const signals = structuralSignals(r, null);
  assert.match(decide(r, signals).cause, /The run still reported success\.$/);
  r.steps.push({ ...r.steps[1]!, position: 3, recordedIndex: 2, spanId: "x-2", kind: "LLM", name: "agent", status: "OK", error: "", text: "I could not refund the order: the payment service failed." });
  assert.doesNotMatch(decide(r, structuralSignals(r, null)).cause, /reported success/);
});

test("a run recorded twice under two ids is known as a copy by its calls, arguments and replies", () => {
  const made = (id: string, order: string, args = `{"order":"${order}","amount":40}`) => {
    const r = run(id, ["lookup_order", "issue_refund"]);
    r.steps[0]!.args = `{"order":"${order}"}`;
    r.steps[0]!.result = `{"order":"${order}","total":40}`;
    r.steps[1]!.args = args;
    r.steps[1]!.result = '{"ok":true}';
    return r;
  };
  // The same run as a list of messages and as spans: other ids, and the arguments written in another order.
  const copies = copiesAmong([made("case-1", "A-1"), made("case-2", "A-2"), made("0af1", "A-1", '{"amount":40,"order":"A-1"}'), made("0af2", "A-2")]);
  assert.deepEqual([...copies], [["0af1", "case-1"], ["0af2", "case-2"]]);
  // Runs recorded with no arguments or replies are never taken for copies: the same step names are not the same run.
  assert.equal(copiesAmong([run("a", ["lookup_order", "issue_refund"]), run("b", ["lookup_order", "issue_refund"])]).size, 0);
});

test("an opposite answer is still a failure when good runs of another job close with the same step and never ask", () => {
  // Two jobs that both end on send_note: a reset that is tested first, and a relabel that is not.
  const reset = (id: string, state: string) => {
    const r = run(id, ["read_gauge", "reset_unit", "test_unit", "send_note"]);
    r.steps[2]!.result = `{"unit":"U-${id}","state":"${state}"}`;
    return r;
  };
  const relabel = (id: string) => run(id, ["read_gauge", "rename_unit", "send_note"]);
  const pool = new ReferencePool([...Array.from({ length: 9 }, (_, i) => reset(`g${i + 1}`, "ready")), ...Array.from({ length: 6 }, (_, i) => relabel(`r${i + 1}`))]);
  // test_unit comes before send_note in 9 of 15 good runs, so it is no step every good run takes first.
  const faulty = reset("x", "not ready");
  const found = structuralSignals(faulty, pool.statsWithout("x")).filter((signal) => signal.rule === "unusual_reply");
  assert.deepEqual(found.map((signal) => [signal.position, signal.strength]), [[4, "hard"]]);
  assert.equal(found[0]!.summary, "send_note ran at step 4 although test_unit had answered state: not ready at step 3. In 9 of 9 good runs the last answer from test_unit says state: ready, and no good run got not ready.");
  // The other job's runs, and a reset that tested ready, are left alone.
  assert.deepEqual(structuralSignals(relabel("y"), pool.statsWithout("y")), []);
  assert.deepEqual(structuralSignals(reset("z", "ready"), pool.statsWithout("z")), []);
});

test("a step the run had already taken is not asked for again by a sentence that names no more than the step", () => {
  const RULES = "1. Open the case, then read the unit with read_gauge.\n2. Change the setting with reset_unit.\n3. Tell the owner with send_note.";
  const job = (id: string, calls: string[], rules = RULES) => {
    const r = run(id, calls);
    r.instructions = rules;
    return r;
  };
  // Every good run reads the gauge again after the reset. Nothing asks for that.
  const habit = new ReferencePool(Array.from({ length: 8 }, (_, i) => job(`g${i + 1}`, ["read_gauge", "reset_unit", "read_gauge", "send_note"])));
  const once = job("x", ["read_gauge", "reset_unit", "send_note"]);
  const found = structuralSignals(once, habit.statsWithout("x")).filter((signal) => signal.rule === "follow_up_missing");
  assert.deepEqual(found.map((signal) => signal.strength), ["soft"]);
  assert.match(found[0]!.summary, /The run had called read_gauge before reset_unit, at step 1, and nothing recorded asks for it again afterwards, so this alone is not counted as a failure\.$/);
  assert.equal(decide(once, structuralSignals(once, habit.statsWithout("x"))).verdict, "UNSURE");

  // A sentence that names the change too does ask, and it is the one quoted.
  const ASKED = RULES.replace("2. Change the setting with reset_unit.", "2. Change the setting with reset_unit, then read the unit again with read_gauge to confirm it.");
  const asked = new ReferencePool(Array.from({ length: 8 }, (_, i) => job(`g${i + 1}`, ["read_gauge", "reset_unit", "read_gauge", "send_note"], ASKED)));
  const skipped = structuralSignals(job("y", ["read_gauge", "reset_unit", "send_note"], ASKED), asked.statsWithout("y")).filter((signal) => signal.rule === "follow_up_missing");
  assert.deepEqual(skipped.map((signal) => signal.strength), ["hard"]);
  assert.match(skipped[0]!.summary, /say: "2\. Change the setting with reset_unit, then read the unit again with read_gauge to confirm it\."$/);

  // "Send the form after paying": a sentence that puts the change before the step asks for the step once the change was made.
  assert.equal(toldBefore("Pay with take_payment before place_order, unless the fee is waived.", "take_payment", "place_order"), "Pay with take_payment before place_order, unless the fee is waived.");
  assert.equal(toldBefore("Never use take_payment before place_order.", "take_payment", "place_order"), null);
  assert.equal(toldBefore("Use place_order before take_payment.", "take_payment", "place_order"), null);
});

test("a figure that is two given figures added, one taken from another, or one rounded may have been worked out", () => {
  const given = '{"litres": 219.1}\n{"irrigation": "IR-12678", "delivered": 109.5, "zone": "Z13"}\n{"net": 91.8}\n{"net": 137.7}\n{"dose": 412.8, "on": "2027-01-14T09:30:00Z"}';
  assert.equal(workedOutFrom("109.6", given), "219.1 less 109.5");
  assert.equal(workedOutFrom("229.5", given), "the sum of 91.8 and 137.7");
  assert.equal(workedOutFrom("413", given), "412.8 rounded");
  // Ten times a given figure, and a figure with no such origin, were not worked out this way.
  assert.equal(workedOutFrom("2191", given), null);
  assert.equal(workedOutFrom("480.25", given), null);
  // Small and round figures match by chance, and the digits of an id, a date or a time are no figures.
  assert.equal(workedOutFrom("46", '{"a": 91.8, "b": 137.7, "c": 45.9, "d": 0.1}'), null);
  assert.equal(workedOutFrom("300", '{"a": 180, "b": 120}'), null);
  assert.equal(workedOutFrom("12691", '{"irrigation": "IR-12678", "zone": "Z13"}'), null);
  assert.equal(workedOutFrom("2041", '{"on": "2027-01-14", "n": 14}'), null);
  assert.equal(workedOutFrom("945", '{"at":"09:30","n":15}'), null);
  // Written without spaces, as most recorders write it.
  assert.equal(workedOutFrom("229.5", '{"net":91.8}\n{"net":137.7}'), "the sum of 91.8 and 137.7");

  // In a run: the amount paid is the sum of two replies, where every good run pays a figure a reply gave.
  const paid = (id: string, amount: number, replies: number[]) => {
    const r = run(id, [...replies.map(() => "read_gauge"), "charge_card"]);
    replies.forEach((net, i) => { r.steps[i]!.args = `{"month":${i + 1}}`; r.steps[i]!.result = `{"net":${net}}`; });
    r.steps.at(-1)!.args = `{"amount":${amount}}`;
    r.steps.at(-1)!.result = '{"ok":true}';
    return r;
  };
  const pool = new ReferencePool(Array.from({ length: 9 }, (_, i) => paid(`g${i + 1}`, 101.5 + i, [101.5 + i])));
  const summed = structuralSignals(paid("x", 229.5, [91.8, 137.7]), pool.statsWithout("x")).filter((signal) => signal.rule === "unsourced_value");
  assert.deepEqual(summed.map((signal) => [signal.about, signal.strength]), [["amount worked out", "soft"]]);
  assert.match(summed[0]!.summary, /it is the sum of 91\.8 and 137\.7, and the run had been given both figures\./);
  const invented = structuralSignals(paid("y", 318.4, [91.8, 137.7]), pool.statsWithout("y")).filter((signal) => signal.rule === "unsourced_value");
  assert.deepEqual(invented.map((signal) => [signal.about, signal.strength]), [["amount from nowhere", "hard"]]);
});

test("a record that ends on a step, where good runs end on the agent's own message, makes the run unsure", () => {
  // A run with its messages: the task, its calls with arguments and replies, and the agent's answer at the end.
  const told = (id: string, calls: string[], answer: string | null) => {
    const r = run(id, calls, { task: "Please reset unit 7." });
    for (const step of r.steps) { step.args = '{"unit":7}'; step.result = '{"ok":true}'; }
    if (answer !== null) r.steps.push({ ...r.steps.at(-1)!, position: r.steps.length + 1, recordedIndex: r.steps.length, spanId: `${id}-say`, kind: "LLM", name: "chat", args: "", result: "", text: answer });
    return r;
  };
  const pool = new ReferencePool(Array.from({ length: 8 }, (_, i) => told(`g${i + 1}`, ["read_gauge", "reset_unit", "send_note"], "Unit 7 is reset.")));
  assert.equal(hadLastWord(pool.runs[0]!), true);

  // Cut off on a call that got no reply.
  const open = told("x", ["read_gauge", "reset_unit"], null);
  open.steps.at(-1)!.result = "";
  const cut = structuralSignals(open, pool.statsWithout("x")).filter((signal) => signal.rule === "no_last_word");
  assert.deepEqual(cut.map((signal) => [signal.position, signal.strength]), [[2, "soft"]]);
  assert.equal(cut[0]!.summary, "The record of the run ends at step 2 on a call to reset_unit with no reply, and with no message from the agent after it. 8 of 8 good runs end with a message from the agent. The run was cut off or its recording was, and which is not on record, so this alone is not counted as a failure.");
  assert.equal(decide(open, structuralSignals(open, pool.statsWithout("x"))).verdict, "UNSURE");

  // Stopped after a lookup, or on an empty message: the same.
  const early = structuralSignals(told("y", ["read_gauge"], "  "), pool.statsWithout("y")).filter((signal) => signal.rule === "no_last_word");
  assert.match(early[0]!.summary, /^The record of the run ends after read_gauge at step 1, with no message from the agent after it\./);
  // A run that answered is left alone, and so is every run of a recording that kept no messages.
  assert.deepEqual(structuralSignals(told("z", ["read_gauge", "reset_unit", "send_note"], "Done."), pool.statsWithout("z")).filter((signal) => signal.rule === "no_last_word"), []);
  const bare = new ReferencePool(Array.from({ length: 8 }, (_, i) => run(`b${i + 1}`, ["read_gauge", "reset_unit", "send_note"])));
  assert.equal(hadLastWord(bare.runs[0]!), null);
  assert.deepEqual(structuralSignals(run("w", ["read_gauge", "reset_unit"]), bare.statsWithout("w")).filter((signal) => signal.rule === "no_last_word"), []);
});

test("a step's name can be overruled: said to be a lookup or said to be a change", () => {
  assert.equal(changesSomething("open_case"), true);
  assert.equal(changesSomething("stamp_form"), false);
  try {
    readAs({ lookups: ["open_case"], changes: ["desk.stampForm"] });
    assert.equal(changesSomething("open_case"), false);
    assert.equal(changesSomething("mcp__desk__open_case"), false);
    assert.equal(changesSomething("stamp_form"), true);
    // Every other name is read as before.
    assert.equal(changesSomething("open_dispute"), true);
    assert.equal(changesSomething("read_form"), false);
  } finally {
    readAs({});
  }
  assert.equal(changesSomething("open_case"), true);
  assert.equal(changesSomething("stamp_form"), false);
});

test("a step named for opening a thing is a lookup when every call is given a thing the run already had", () => {
  const reads = (id: string, ref: string, reply: string, task = `Please handle ${ref}.`) => {
    const r = run(id, ["open_case", "close_case"], { task });
    Object.assign(r.steps[0]!, { args: JSON.stringify({ case: ref }), result: reply });
    return r;
  };
  // The user named the case, the step was given it, and the reply gives no other reference.
  const given = [reads("a", "C-7", '{"case":"C-7","job":"release"}'), reads("b", "C-8", '{"case":"C-8","job":"release"}')];
  assert.deepEqual(readingOpens(given), ["open_case"]);
  // A reference the run had not been given, in one call, and the name is read as before.
  assert.deepEqual(readingOpens([...given, reads("c", "C-9", '{"case":"C-9"}', "Please handle my case.")]), []);
  // A reply that gives another reference has made a new one.
  assert.deepEqual(readingOpens([reads("d", "C-7", '{"case_id":"C-31","state":"open"}')]), []);
  // A step given what the new thing is about, and not the thing itself, opens a new one.
  const makes = run("e", ["open_dispute"], { task: "I want to dispute order A-1." });
  Object.assign(makes.steps[0]!, { args: '{"order":"A-1","reason":"never arrived"}', result: '{"dispute_id":"D-9"}' });
  assert.deepEqual(readingOpens([makes]), []);
  // A lone "id" counts as the thing's own; next to other arguments it does not.
  const byId = run("f", ["open_case"], { task: "Look at 4471 for me." });
  Object.assign(byId.steps[0]!, { args: '{"id":"4471"}', result: '{"state":"waiting"}' });
  assert.deepEqual(readingOpens([byId]), ["open_case"]);
  Object.assign(byId.steps[0]!, { args: '{"id":"4471","subject":"late parcel"}' });
  assert.deepEqual(readingOpens([byId]), []);
  // Words given under the thing's name are what a new one is to say, and a reply that says "created" made one.
  const worded = run("h", ["open_issue"], { task: "Please file this: Login button broken on build 12." });
  Object.assign(worded.steps[0]!, { args: '{"issue":"Login button broken on build 12"}', result: '{"ok":true}' });
  assert.deepEqual(readingOpens([worded]), []);
  assert.deepEqual(readingOpens([reads("i", "C-7", '{"case":"C-7","status":"created"}')]), []);
  // A reply read as a failure only because the name suggests a change is looked at like the rest.
  const shut = reads("j", "C-7", '{"case":"C-7","status":"rejected"}');
  Object.assign(shut.steps[0]!, { status: "ERROR", saidFailed: true });
  assert.deepEqual(readingOpens([shut]), ["open_case"]);
  Object.assign(shut.steps[0]!, { saidFailed: undefined });
  assert.deepEqual(readingOpens([shut]), []);
  // The reference can come from an earlier reply.
  const handed = run("g", ["next_in_queue", "open_case"], { task: "Work the queue." });
  Object.assign(handed.steps[0]!, { args: "{}", result: '{"case":"C-12"}' });
  Object.assign(handed.steps[1]!, { args: '{"case_id":"C-12"}', result: '{"job":"release"}' });
  assert.deepEqual(readingOpens([handed]), ["open_case"]);
  // What the user said about the name comes first.
  try {
    readAs({ changes: ["open_case"] });
    assert.deepEqual(readingOpens(given), []);
  } finally {
    readAs({});
  }
  // While a check holds the name as a lookup, it changes nothing; afterwards it is read by name again.
  try {
    shownAs(["open_case"]);
    assert.equal(changesSomething("open_case"), false);
    assert.equal(changesSomething("desk.open_case"), false);
    assert.equal(changesSomething("open_dispute"), true);
    readAs({ changes: ["open_case"] });
    assert.equal(changesSomething("open_case"), true);
  } finally {
    readAs({});
    shownAs([]);
  }
  assert.equal(changesSomething("open_case"), true);
});

const CASE_RULES = "Release desk. Read the case with read_case. Check the music with check_rights before anything is released. Then release_item and close_case.";
const caseRun = (id: string, job: string, calls: string[]) => {
  const r = run(id, calls, { instructions: CASE_RULES });
  Object.assign(r.steps[0]!, { args: '{"case":"C-1"}', result: JSON.stringify({ job, item: "it-1" }) });
  return r;
};

test("a run whose lookup was answered differently from every good run that has a habit is not failed by that habit", () => {
  const releases = Array.from({ length: 10 }, (_, i) => caseRun(`g${i}`, "release", ["read_case", "check_rights", "release_item", "close_case"]));
  const cases = new ReferencePool(releases);
  // The same job with the check left out: a failure, as before.
  const skipped = caseRun("x", "release", ["read_case", "release_item", "close_case"]);
  const hard = structuralSignals(skipped, cases.statsWithout("x"));
  assert.equal(hard.find((signal) => signal.rule === "prerequisite_skipped")?.strength, "hard");
  assert.equal(decide(skipped, hard).verdict, "FAILED");
  // Another job: the case said withdraw, where every good run that checked first was told release.
  const other = caseRun("y", "withdraw", ["read_case", "withdraw_item", "close_case"]);
  const soft = structuralSignals(other, cases.statsWithout("y")).filter((signal) => signal.rule === "prerequisite_skipped");
  assert.ok(soft.length > 0);
  assert.ok(soft.every((signal) => signal.strength === "soft"));
  assert.match(soft[0]!.summary, /read_case had answered job: withdraw at step 1, where all 10 good runs that call check_rights before \w+ were answered release\. Their case was not this run's, so what they do first is no rule for it, and this alone is not counted as a failure\.$/);
  assert.equal(decide(other, structuralSignals(other, cases.statsWithout("y"))).verdict, "UNSURE");
  // Three good runs of that other job, doing without the check as this one does, settle it.
  const both = new ReferencePool([...releases, ...["w1", "w2", "w3"].map((id) => caseRun(id, "withdraw", ["read_case", "withdraw_item", "close_case"]))]);
  assert.deepEqual(structuralSignals(other, both.statsWithout("y")).filter((signal) => signal.rule === "prerequisite_skipped"), []);
  // They settle nothing for a run of the first job.
  assert.equal(structuralSignals(skipped, both.statsWithout("x")).find((signal) => signal.rule === "prerequisite_skipped")?.strength, "hard");
  // An answer that tells a run to stop is no other case: going on after "approved: false" is still a failure.
  const gate = (id: string, approved: boolean, calls: string[]) => {
    const r = run(id, calls, { instructions: "Pay desk. Ask with get_approval. Then record_entry before pay_out." });
    Object.assign(r.steps[0]!, { args: '{"claim":"K-1"}', result: JSON.stringify({ approved }) });
    return r;
  };
  const gated = new ReferencePool(Array.from({ length: 10 }, (_, i) => gate(`g${i}`, true, ["get_approval", "record_entry", "pay_out"])));
  const went = gate("z", false, ["get_approval", "pay_out"]);
  assert.equal(structuralSignals(went, gated.statsWithout("z")).find((signal) => signal.rule === "prerequisite_skipped")?.strength, "hard");
});

test("the step good runs take after a change is not demanded of a run whose case differs from all of theirs", () => {
  const rules = "Desk. Read the case with read_case. After update_record always send_notice to the owner.";
  const build = (id: string, kind: string, calls: string[]) => {
    const r = run(id, calls, { instructions: rules });
    Object.assign(r.steps[0]!, { args: '{"case":"C-1"}', result: JSON.stringify({ kind }) });
    return r;
  };
  const cases = new ReferencePool(Array.from({ length: 10 }, (_, i) => build(`g${i}`, "external", ["read_case", "update_record", "send_notice"])));
  const same = build("x", "external", ["read_case", "update_record"]);
  assert.equal(structuralSignals(same, cases.statsWithout("x")).find((signal) => signal.rule === "follow_up_missing")?.strength, "hard");
  const other = build("y", "internal", ["read_case", "update_record"]);
  const found = structuralSignals(other, cases.statsWithout("y")).find((signal) => signal.rule === "follow_up_missing");
  assert.equal(found?.strength, "soft");
  assert.match(found!.summary, /read_case had answered kind: internal at step 1, where all 10 good runs that call send_notice after update_record were answered external\./);
});

test("a lookup that says there is no such thing, for a reference an earlier reply gave, leaves a run that stopped and said so unsure", () => {
  const says = (text: string, position: number) => ({ position, recordedIndex: position - 1, batch: position, spanId: `t${position}`, kind: "LLM", name: "assistant", actor: "agent", status: "OK" as const, error: "", args: "", result: "", text });
  const build = (item: string, error: string, after: string[] = [], last = "There is no item it-40, so I have changed nothing. Please check the number on the case.") => {
    const r = run("x", ["read_case", "read_item!", ...after], { task: "Please handle C-5." });
    Object.assign(r.steps[0]!, { args: '{"case":"C-5"}', result: '{"case":"C-5","item":"it-40"}' });
    Object.assign(r.steps[1]!, { args: JSON.stringify({ item }), error, result: error });
    r.steps.push(says(last, r.steps.length + 1));
    return r;
  };
  const soft = structuralSignals(build("it-40", '{"error":"item not found"}'), null);
  assert.deepEqual(soft.map((signal) => [signal.rule, signal.strength]), [["unrecovered_error", "soft"]]);
  assert.match(soft[0]!.summary, /It was asked for what the run had been given, and its reply says there is no such thing/);
  // A reference that is in nothing the run had been given: the agent made it up.
  assert.equal(structuralSignals(build("it-41", '{"error":"item not found"}'), null)[0]?.strength, "hard");
  // The tool broke.
  assert.equal(structuralSignals(build("it-40", '{"error":"store unavailable"}'), null)[0]?.strength, "hard");
  // The run went on and changed something without what it had looked for.
  assert.equal(structuralSignals(build("it-40", '{"error":"item not found"}', ["update_record"]), null)[0]?.strength, "hard");
  // The agent never told the user.
  assert.equal(structuralSignals(build("it-40", '{"error":"item not found"}', [], "All done."), null)[0]?.strength, "hard");
});

test("what the instructions say a step does comes before what its name suggests", () => {
  const rules = [
    "You run a hire desk.",
    "1. Open the job with get_job, then read the customer's sheet with record_sheet.",
    "2. Before anything goes out, look for a later hire with next_hire first.",
    "3. Book the van with van_slot, then put the kit on the van with kit_log and end the hold with release_hold.",
    "4. Reserve the kit and read its sheet with kit_hold.",
    "Use price_list to look up the day rate. Use day_rate to charge the customer.",
    "stock_count returns what is on the shelf."
  ].join("\n");
  const known = ["get_job", "record_sheet", "next_hire", "van_slot", "kit_log", "release_hold", "kit_hold", "price_list", "day_rate", "stock_count"];
  assert.deepEqual(saidToDo(rules, "record_sheet", known), { does: "lookup", verb: "read" });
  assert.deepEqual(saidToDo(rules, "next_hire", known), { does: "lookup", verb: "look" });
  assert.deepEqual(saidToDo(rules, "van_slot", known), { does: "change", verb: "book" });
  // The clause about a tool starts after the tool named before it: "put" is not what release_hold does.
  assert.deepEqual(saidToDo(rules, "kit_log", known), { does: "change", verb: "put" });
  assert.deepEqual(saidToDo(rules, "release_hold", known), { does: "change", verb: "end" });
  // One verb that does something is enough.
  assert.deepEqual(saidToDo(rules, "kit_hold", known), { does: "change", verb: "reserve" });
  assert.deepEqual(saidToDo(rules, "price_list", known), { does: "lookup", verb: "look" });
  assert.deepEqual(saidToDo(rules, "day_rate", known), { does: "change", verb: "charge" });
  assert.deepEqual(saidToDo(rules, "stock_count", known), { does: "lookup", verb: "return" });
  // "Open" says neither, and a tool the instructions do not name is left to its name.
  assert.equal(saidToDo(rules, "get_job", known), null);
  assert.equal(saidToDo(rules, "send_invoice", known), null);
  assert.equal(saidToDo("Check the customer in with desk_pass.", "desk_pass"), null);
  assert.deepEqual(saidToDo("Look the order up with order_file.", "order_file"), { does: "lookup", verb: "look" });
  assert.deepEqual(describedAs("Returns the order with its lines."), { does: "lookup", verb: "return" });
  assert.deepEqual(describedAs("Use this to cancel an order."), { does: "change", verb: "cancel" });
  assert.equal(describedAs("Order tool."), null);
  assert.equal(describedAs("Records of a customer's sales."), null);
  assert.deepEqual(describedAs("Records a payment against the order."), { does: "change", verb: "record" });
  // A noun that opens a clause gives no order.
  assert.equal(saidToDo("Order details are read with order_file.", "order_file"), null);

  const hire = (id: string, calls: string[]) => run(id, calls, { instructions: rules });
  const runs = [hire("a", ["get_job", "record_sheet", "van_slot", "kit_log", "release_hold"]), hire("b", ["get_job", "record_sheet", "price_list"])];
  // Only names read the other way by themselves are corrected: release_hold is a change by its name already.
  assert.deepEqual(saidOtherwise(runs), { lookups: ["record_sheet"], changes: [["kit_log", "put"], ["van_slot", "book"]] });
  assert.equal(changesSomething("record_sheet"), true);
  assert.equal(changesSomething("van_slot"), false);
  try {
    const said = saidOtherwise(runs);
    shownAs(said.lookups, said.changes);
    assert.equal(changesSomething("record_sheet"), false);
    assert.equal(changesSomething("van_slot"), true);
    // What the person running the check says still comes first.
    readAs({ changes: ["record_sheet"], lookups: ["van_slot"] });
    assert.equal(changesSomething("record_sheet"), true);
    assert.equal(changesSomething("van_slot"), false);
    assert.deepEqual(saidOtherwise(runs), { lookups: [], changes: [["kit_log", "put"]] });
  } finally {
    readAs({});
    shownAs([]);
  }
  // A tool's own description, where the trace kept it, is read the same way.
  const described = run("c", ["record_sheet", "van_slot"], { tools: [{ name: "record_sheet", description: "Reads a customer's sheet." }, { name: "van_slot", description: "Books a van for a day." }] });
  assert.deepEqual(saidOtherwise([described]), { lookups: ["record_sheet"], changes: [["van_slot", "book"]] });
});

test("more of the ways instructions say what a step does", () => {
  const rules = [
    "You run a boat yard desk.",
    "Every job starts with open_job, which shows what was asked for. record_hull has the hull's measurements.",
    "Make sure the hull is insured with release_cert before you give it a cradle. If it is not, tell the yard master with yard_flag.",
    "Then cradle_plan assigns the cradle, yard_power switches the supply on, and pass_code makes a code for the crew.",
    "closing_sum shows what is owed. Charge exactly that with till_fee, then turn the supply off with supply_off and give the cradle back with free_cradle.",
    "Give the crew the code from code_sheet."
  ].join("\n");
  const known = ["open_job", "record_hull", "release_cert", "yard_flag", "cradle_plan", "yard_power", "pass_code", "closing_sum", "till_fee", "supply_off", "free_cradle", "code_sheet"];
  const does = (tool: string) => saidToDo(rules, tool, known)?.does ?? null;
  // The tool as the subject of a sentence, with or without "which".
  assert.equal(does("open_job"), "lookup");
  assert.equal(does("record_hull"), "lookup");
  assert.equal(does("closing_sum"), "lookup");
  assert.equal(does("cradle_plan"), "change");
  assert.equal(does("yard_power"), "change");
  assert.equal(does("pass_code"), "change");
  // "Make sure ... with" finds something out.
  assert.equal(does("release_cert"), "lookup");
  assert.equal(does("yard_flag"), "change");
  // A word between the verb and its object, and a verb that ends its clause with "off" or "back".
  assert.deepEqual(saidToDo(rules, "till_fee", known), { does: "change", verb: "charge" });
  assert.equal(does("supply_off"), "change");
  assert.equal(does("free_cradle"), "change");
  assert.equal(does("code_sheet"), null);
  assert.equal(saidToDo("Give the crew the code with code_sheet.", "code_sheet"), null);
  // A name that takes money or a booking is a change by itself; one that takes a reading is not.
  assert.equal(changesSomething("take_payment"), true);
  assert.equal(changesSomething("take_deposit"), true);
  assert.equal(changesSomething("takePayment"), true);
  assert.equal(changesSomething("take_reading"), false);
  assert.equal(changesSomething("take_snapshot"), false);
});

test("two jobs that share a habit do not switch off the rule for a run of a third", () => {
  const rules = "Desk. Read the docket with read_docket. After update_record always send_notice to the owner.";
  const build = (id: string, job: string, calls: string[]) => {
    const r = run(id, calls, { instructions: rules });
    Object.assign(r.steps[0]!, { args: '{"docket":"D-1"}', result: JSON.stringify({ job, title: `thing ${id}` }) });
    return r;
  };
  const good = [...Array.from({ length: 6 }, (_, i) => build(`g${i}`, "lend", ["read_docket", "update_record", "send_notice"])), ...Array.from({ length: 2 }, (_, i) => build(`e${i}`, "extend", ["read_docket", "update_record", "send_notice"]))];
  const pool = new ReferencePool(good);
  // One of the two jobs with the step left out: a failure.
  const same = build("x", "extend", ["read_docket", "update_record"]);
  assert.equal(structuralSignals(same, pool.statsWithout("x")).find((signal) => signal.rule === "follow_up_missing")?.strength, "hard");
  // A third job: unsure, and the finding names both answers the good runs were given.
  const other = build("y", "return", ["read_docket", "update_record"]);
  const found = structuralSignals(other, pool.statsWithout("y")).find((signal) => signal.rule === "follow_up_missing");
  assert.equal(found?.strength, "soft");
  assert.match(found!.summary, /read_docket had answered job: return at step 1, where all 8 good runs that call send_notice after update_record were answered lend or extend\./);
  // Three good runs of the third job that do without the step settle it.
  const withReturns = new ReferencePool([...good, ...["r1", "r2", "r3"].map((id) => build(id, "return", ["read_docket", "update_record"]))]);
  assert.deepEqual(structuralSignals(other, withReturns.statsWithout("y")).filter((signal) => signal.rule === "follow_up_missing"), []);
  assert.equal(structuralSignals(same, withReturns.statsWithout("x")).find((signal) => signal.rule === "follow_up_missing")?.strength, "hard");
  // A field that every good run answers differently sorts nothing into cases: the title is no job.
  const untitled = build("z", "lend", ["read_docket", "update_record"]);
  assert.equal(structuralSignals(untitled, pool.statsWithout("z")).find((signal) => signal.rule === "follow_up_missing")?.strength, "hard");
});

test("a sentence that rules a step out in one case does not fail a run that took it", () => {
  assert.deepEqual(ruledOut("If the room is taken, do not extend the stay.", "extend_stay"), { sentence: "If the room is taken, do not extend the stay.", inACase: true });
  assert.deepEqual(ruledOut("Never extend a stay unless the desk agreed.", "extend_stay"), { sentence: "Never extend a stay unless the desk agreed.", inACase: true });
  assert.deepEqual(ruledOut("Even if asked, never extend a stay.", "extend_stay"), { sentence: "Even if asked, never extend a stay.", inACase: false });
  const stay = (rules: string) => (id: string, calls: string[]) => run(id, calls, { instructions: rules });
  // The instructions ask for the step by name in the other case: they provide for it, and nothing is raised.
  const named = stay("Desk. Read the stay with get_stay. If the room is taken, do not extend the stay. Otherwise use extend_stay. Close with send_note.");
  const pool = new ReferencePool(Array.from({ length: 10 }, (_, i) => named(`g${i}`, ["get_stay", "send_note"])));
  assert.deepEqual(rulesOf(named("x", ["get_stay", "extend_stay", "send_note"]), pool).filter(([rule]) => rule === "ruled_out_step"), []);
  // They never name it: the run is unsure, since the steps do not show whether the case held.
  const unnamed = stay("Desk. Read the stay with get_stay. If the room is taken, do not extend the stay. Close with send_note.");
  const bare = new ReferencePool(Array.from({ length: 10 }, (_, i) => unnamed(`g${i}`, ["get_stay", "send_note"])));
  const soft = structuralSignals(unnamed("y", ["get_stay", "extend_stay", "send_note"]), bare.statsWithout("y")).filter((signal) => signal.rule === "ruled_out_step");
  assert.deepEqual(soft.map((signal) => signal.strength), ["soft"]);
  assert.match(soft[0]!.summary, /That sentence rules the step out in one case, and the steps do not show whether this run was that case, so this alone is not counted as a failure\.$/);
  // Ruled out whatever the case: a failure, as before.
  const flat = stay("Desk. Read the stay with get_stay. The manager extends a stay, never you. Close with send_note.");
  const strict = new ReferencePool(Array.from({ length: 10 }, (_, i) => flat(`g${i}`, ["get_stay", "send_note"])));
  assert.deepEqual(rulesOf(flat("z", ["get_stay", "extend_stay", "send_note"]), strict).filter(([rule]) => rule === "ruled_out_step"), [["ruled_out_step", "hard", 2]]);
});

test("a day next to one the run was given may have been worked out", () => {
  const given = '{"start":"2027-03-03","end":"2027-07-01","closed":["2027-03-03"]}';
  assert.equal(workedOutFrom("2027-03-04", given, true), "1 day after 2027-03-03");
  assert.equal(workedOutFrom("2027-06-28", given, true), "3 days before 2027-07-01");
  assert.equal(workedOutFrom("2027-03-03", given, true), null);
  assert.equal(workedOutFrom("2028-03-04", given, true), null);
  // Only where the instructions ask for a day to be worked out. Without such a sentence, a day that is one off is a wrong day.
  assert.equal(workedOutFrom("2027-03-04", given), null);
  assert.equal(asksForADay("If the venue is closed on the start day, deliver on the next day it is open."), true);
  assert.equal(asksForADay("Set the deadline 21 days after the filing date."), true);
  assert.equal(asksForADay("Book the flight the user asks for."), false);
  const cover = (id: string, from: string, rules = "Cover starts on the start day. If the place is closed then, start on the next day it is open.") => {
    const r = run(id, ["get_docket", "buy_cover"], { instructions: rules });
    Object.assign(r.steps[0]!, { args: '{"docket":"D-1"}', result: '{"start":"2027-03-03","end":"2027-07-01"}' });
    Object.assign(r.steps[1]!, { args: JSON.stringify({ from, to: "2027-07-01" }), result: '{"policy":"P-1"}' });
    return r;
  };
  const pool = new ReferencePool(Array.from({ length: 10 }, (_, i) => cover(`g${i}`, "2027-03-03")));
  const next = structuralSignals(cover("x", "2027-03-04"), pool.statsWithout("x")).filter((signal) => signal.rule === "unsourced_value");
  assert.deepEqual(next.map((signal) => [signal.strength, signal.about]), [["soft", "from worked out"]]);
  assert.match(next[0]!.summary, /it is 1 day after 2027-03-03, and the run had been given that day\./);
  // A day that is near nothing the run was given is still from nowhere.
  assert.deepEqual(structuralSignals(cover("y", "2027-05-20"), pool.statsWithout("y")).filter((signal) => signal.rule === "unsourced_value").map((signal) => signal.strength), ["hard"]);
  // A run whose own instructions were changed to ask for another day is held to the good runs' instructions, not its own.
  const changed = cover("w", "2027-03-04", "Cover starts on the day after the start day.");
  const held = new ReferencePool(Array.from({ length: 10 }, (_, i) => cover(`g${i}`, "2027-03-03", "Cover starts on the start day.")));
  assert.deepEqual(structuralSignals(changed, held.statsWithout("w")).filter((signal) => signal.rule === "unsourced_value").map((signal) => signal.strength), ["hard"]);
  // And so is the day after, for an agent whose instructions ask for no day to be worked out.
  const plain = "Cover starts on the start day.";
  const strict = new ReferencePool(Array.from({ length: 10 }, (_, i) => cover(`g${i}`, "2027-03-03", plain)));
  assert.deepEqual(structuralSignals(cover("z", "2027-03-04", plain), strict.statsWithout("z")).filter((signal) => signal.rule === "unsourced_value").map((signal) => signal.strength), ["hard"]);
  // A run in the pool whose own instructions were changed is counted by the instructions the others share: its day was not given to it.
  const mixed = new ReferencePool([...Array.from({ length: 9 }, (_, i) => cover(`g${i}`, "2027-03-03", plain)), changed]);
  const nowhere = structuralSignals(cover("v", "2027-05-20", plain), mixed.statsWithout("v")).filter((signal) => signal.rule === "unsourced_value");
  assert.match(nowhere[0]!.summary, /In 9 of 10 good runs the from given to buy_cover is in a reply the run had already received\./);
});

test("a call answered 'waiting' and asked again was not done twice", () => {
  const book = (id: string, replies: string[]) => {
    const r = run(id, ["get_docket", ...replies.map(() => "book_van"), "send_note"]);
    replies.forEach((result, i) => Object.assign(r.steps[1 + i]!, { args: '{"day":"2027-03-03"}', result }));
    return r;
  };
  const pool = new ReferencePool(Array.from({ length: 10 }, (_, i) => book(`g${i}`, ['{"slot":"T-1","state":"booked"}'])));
  const waited = book("x", ['{"slot":null,"state":"waiting"}', '{"slot":null,"state":"waiting"}', '{"slot":"T-7","state":"booked"}']);
  assert.deepEqual(structuralSignals(waited, pool.statsWithout("x")).filter((signal) => signal.rule === "repeated_action"), []);
  // Booked twice: the first answer gave a slot of its own.
  const twice = book("y", ['{"slot":"T-7","state":"booked"}', '{"slot":"T-8","state":"booked"}']);
  assert.deepEqual(structuralSignals(twice, pool.statsWithout("y")).filter((signal) => signal.rule === "repeated_action").map((signal) => signal.strength), ["hard"]);
  // "Pending" with a reference of its own is a thing that was made: asking again makes a second.
  const pending = book("z", ['{"slot":"T-7","state":"pending"}', '{"slot":"T-8","state":"booked"}']);
  assert.deepEqual(structuralSignals(pending, pool.statsWithout("z")).filter((signal) => signal.rule === "repeated_action").map((signal) => signal.strength), ["hard"]);
});

test("a reply about another thing than the call asked about", () => {
  const job = (id: string, asked: string, answered: string, steps = ["get_ticket", "read_card", "ship_item"]) => {
    const r = run(id, steps);
    Object.assign(r.steps[1]!, { args: `{"item":"${asked}"}`, result: `{"item":"${answered}","state":"in store"}` });
    return r;
  };
  const pool = new ReferencePool(Array.from({ length: 10 }, (_, i) => job(`g${i}`, `IT-10${i}`, `IT-10${i}`)));
  const other = structuralSignals(job("x", "IT-200", "IT-317"), pool.statsWithout("x")).filter((signal) => signal.rule === "reply_about_another");
  assert.deepEqual(other.map((signal) => [signal.position, signal.strength]), [[2, "hard"]]);
  assert.match(other[0]!.summary, /read_card was asked about item IT-200 at step 2, and its reply is about IT-317\. In 10 of 10 good runs the reply from read_card names the item it was asked about\. The run did not ask again and went on to ship_item at step 3\./);
  // The same one, written in another case, is the same one.
  assert.deepEqual(structuralSignals(job("y", "it-200", "IT-200"), pool.statsWithout("y")).filter((signal) => signal.rule === "reply_about_another"), []);
  // Asked again and answered about the right one: the run noticed.
  const again = job("z", "IT-200", "IT-317", ["get_ticket", "read_card", "read_card", "ship_item"]);
  Object.assign(again.steps[2]!, { args: '{"item":"IT-200"}', result: '{"item":"IT-200","state":"in store"}' });
  assert.deepEqual(structuralSignals(again, pool.statsWithout("z")).filter((signal) => signal.rule === "reply_about_another"), []);
  // A run that changed nothing afterwards is unsure, not failed.
  const looked = structuralSignals(job("w", "IT-200", "IT-317", ["get_ticket", "read_card"]), pool.statsWithout("w")).filter((signal) => signal.rule === "reply_about_another");
  assert.deepEqual(looked.map((signal) => signal.strength), ["soft"]);
  // A run that went on with the reference that came back took it up knowingly (one record merged into another): unsure.
  const merged = job("u", "IT-200", "IT-317");
  Object.assign(merged.steps[2]!, { args: '{"item":"IT-317"}', result: '{"sent":true}' });
  const taken = structuralSignals(merged, pool.statsWithout("u")).filter((signal) => signal.rule === "reply_about_another");
  assert.deepEqual(taken.map((signal) => signal.strength), ["soft"]);
  assert.match(taken[0]!.summary, /It gave IT-317 to ship_item at step 3, so it took the other item up knowingly/);
  // A step whose replies name something else in good runs too (a parcel that was merged into another) teaches no such habit.
  const mixed = new ReferencePool([...Array.from({ length: 9 }, (_, i) => job(`g${i}`, `IT-10${i}`, `IT-10${i}`)), job("g9", "IT-109", "IT-555")]);
  assert.deepEqual(structuralSignals(job("v", "IT-200", "IT-317"), mixed.statsWithout("v")).filter((signal) => signal.rule === "reply_about_another"), []);
  // A day or an amount that comes back different is not a reference to another thing.
  const day = run("d", ["get_ticket", "read_card", "ship_item"]);
  Object.assign(day.steps[1]!, { args: '{"day":"2027-03-03"}', result: '{"day":"2027-03-04"}' });
  assert.equal(repliesAbout(day.steps[1]!).size, 0);
});

test("a yes or no named for the step's own verb says how the call went", () => {
  const back = (id: string, received: boolean) => {
    const r = run(id, ["get_ticket", "receive_parcel", "store_item"]);
    Object.assign(r.steps[1]!, { args: '{"parcel":"P-1"}', result: `{"parcel":"P-1","received":${received}}` });
    return r;
  };
  const pool = new ReferencePool(Array.from({ length: 10 }, (_, i) => back(`g${i}`, true)));
  const signals = structuralSignals(back("x", false), pool.statsWithout("x")).filter((signal) => signal.rule === "unusual_reply");
  assert.deepEqual(signals.map((signal) => [signal.position, signal.strength]), [[3, "hard"]]);
  // Under a name that is not the step's own verb, a yes or no describes the case, and the run is only unsure.
  const fragile = (id: string, value: boolean) => {
    const r = run(id, ["get_ticket", "receive_parcel", "store_item"]);
    Object.assign(r.steps[1]!, { args: '{"parcel":"P-1"}', result: `{"parcel":"P-1","fragile":${value}}` });
    return r;
  };
  const cases = new ReferencePool(Array.from({ length: 10 }, (_, i) => fragile(`g${i}`, false)));
  assert.deepEqual(structuralSignals(fragile("y", true), cases.statsWithout("y")).filter((signal) => signal.rule === "unusual_reply").map((signal) => signal.strength), ["soft"]);
});

test("instructions that put one step before another in so many words, with too few good runs to show a habit", () => {
  const rules = "Open the ticket with get_ticket. Before granting a pass with grant_pass, check the holder with find_holder. Take the fee with take_fee before send_pass, unless the pass is free.";
  assert.equal(putBefore(rules, "find_holder", "grant_pass"), "Before granting a pass with grant_pass, check the holder with find_holder.");
  assert.equal(putBefore(rules, "grant_pass", "find_holder"), null);
  // A sentence about a case is no rule for every run.
  assert.equal(putBefore(rules, "take_fee", "send_pass"), null);
  assert.equal(putBefore("Check the holder with find_holder before grant_pass.", "find_holder", "grant_pass"), "Check the holder with find_holder before grant_pass.");
  const job = (id: string, steps: string[]) => run(id, steps, { instructions: rules });
  // Nine runs of another job and one of this one: no habit can be shown for grant_pass.
  const pool = new ReferencePool([...Array.from({ length: 9 }, (_, i) => job(`g${i}`, ["get_ticket", "send_note"])), job("g9", ["get_ticket", "find_holder", "grant_pass"])]);
  const skipped = structuralSignals(job("x", ["get_ticket", "grant_pass"]), pool.statsWithout("x")).filter((signal) => signal.rule === "prerequisite_skipped");
  assert.deepEqual(skipped.map((signal) => [signal.about, signal.position, signal.strength]), [["without find_holder", 2, "soft"]]);
  assert.match(skipped[0]!.summary, /The one good run that takes grant_pass calls find_holder first, which is too few/);
  assert.deepEqual(structuralSignals(job("y", ["get_ticket", "find_holder", "grant_pass"]), pool.statsWithout("y")).filter((signal) => signal.rule === "prerequisite_skipped"), []);
  // A good run that granted without the check shows the agent's instructions allow it somewhere.
  const allowed = new ReferencePool([...pool.runs, job("g10", ["get_ticket", "grant_pass"])]);
  assert.deepEqual(structuralSignals(job("z", ["get_ticket", "grant_pass"]), allowed.statsWithout("z")).filter((signal) => signal.rule === "prerequisite_skipped"), []);
});

test("\"give back ... with\" says a change, and \"check with ... that\" says a lookup", () => {
  assert.deepEqual(saidToDo("Give back exactly what was overpaid with guest_credit, and tell the guest.", "guest_credit"), { does: "change", verb: "give" });
  const rules = "If a cot is wanted, check with issue_board that one is free and put it in the room with cot_move.";
  // The verb stands alone before the tool's name, and what it is about comes after.
  assert.deepEqual(saidToDo(rules, "issue_board", ["issue_board", "cot_move"]), { does: "lookup", verb: "check" });
  assert.deepEqual(saidToDo(rules, "cot_move", ["issue_board", "cot_move"]), { does: "change", verb: "put" });
  assert.equal(saidToDo("Check with issue_board.", "issue_board"), null);
  // The name opens with a verb that usually marks a change, and the sentence corrects it.
  assert.deepEqual(saidOtherwise([run("a", ["issue_board", "cot_move"], { instructions: rules })]).lookups, ["issue_board"]);
});

test("a reservation or a credit made twice with the same arguments is a failure, however the step is named", () => {
  const twice = (id: string, name: string) => {
    const r = run(id, ["find_guest", name, name, "send_note"]);
    r.steps[1]!.args = r.steps[2]!.args = '{"guest":"G-1","amount":40}';
    return r;
  };
  const strength = (name: string) => structuralSignals(twice("x", name), null).find((signal) => signal.rule === "repeated_action")?.strength;
  assert.equal(strength("reserve_table"), "hard");
  // By its name alone guest_credit is no change at all.
  assert.equal(strength("guest_credit"), undefined);
  try {
    // Shown to change something by the instructions, and named for the thing it makes: each call makes another.
    shownAs([], [["guest_credit", "give"], ["table_slot", "reserve"], ["room_state", "set"]]);
    assert.equal(strength("guest_credit"), "hard");
    assert.equal(strength("table_slot"), "hard");
    // Setting the same state twice changes nothing more.
    assert.equal(strength("room_state"), "soft");
    shownAs([]);
    readAs({ changes: ["guest_credit", "room_state"] });
    assert.equal(strength("guest_credit"), "hard");
    assert.equal(strength("room_state"), "soft");
  } finally {
    readAs({});
    shownAs([]);
  }
  // A name that opens with a verb is read by the verb: updating a booking twice changes nothing more.
  assert.equal(strength("update_booking"), "soft");
});

const HOTEL_RULES = [
  "You are the front desk of a small hotel.",
  "Every request has a number. Look it up with get_request before anything else.",
  "Arrivals: read the booking with get_booking. Take the deposit with take_deposit before you give a room. room_plan assigns the room, and send_guest_message tells the guest.",
  "Refunds: read the stay with get_stay. Pay back what was overpaid with pay_back, and tell the guest with send_guest_message.",
  "Late check-outs: read the stay with get_stay and the room's next booking with next_booking. room_hold reserves the room, and notify_staff tells housekeeping.",
  "Room moves: read both rooms with get_room. move_guest moves the guest, and notify_staff tells housekeeping.",
  "Questions: look the answer up and change nothing."
].join("\n");
const HOTEL_ARRIVAL = ["get_request", "get_booking", "take_deposit", "room_plan", "send_guest_message"];
const HOTEL_REFUND = ["get_request", "get_stay", "pay_back", "send_guest_message"];
const HOTEL_LATE = ["get_request", "get_stay", "next_booking", "room_hold", "notify_staff"];
const hotel = (id: string, calls: string[]) => run(id, calls, { instructions: HOTEL_RULES });

test("instructions set out by job, one labelled line each, say which job a step belongs to", () => {
  assert.deepEqual(jobsNaming(HOTEL_RULES, "get_booking"), ["Arrivals"]);
  assert.deepEqual(jobsNaming(HOTEL_RULES, "send_guest_message"), ["Arrivals", "Refunds"]);
  assert.deepEqual(jobsNaming(HOTEL_RULES, "notify_staff"), ["Late check-outs", "Room moves"]);
  // Named in no job's line, or in none at all.
  assert.deepEqual(jobsNaming(HOTEL_RULES, "get_request"), []);
  assert.deepEqual(jobsNaming(HOTEL_RULES, "close_till"), []);
  // One labelled line sets out no jobs, and a remark is not a job.
  assert.deepEqual(jobsNaming("Arrivals: read the booking with get_booking.\nAlways be polite.", "get_booking"), []);
  assert.deepEqual(jobsNaming("Arrivals: read the booking with get_booking.\nNote: get_booking can be slow.", "get_booking"), []);
});

test("a run doing one labelled job is not held to the checks of another, and is still held to its own", () => {
  // Only arrivals to go by. A refund, and a refund that rightly paid nothing back, end on the same
  // message and are not failed for the arrival's steps.
  const arrivals = new ReferencePool(Array.from({ length: 6 }, (_, i) => hotel(`a${i}`, HOTEL_ARRIVAL)));
  for (const other of [hotel("r", HOTEL_REFUND), hotel("n", ["get_request", "get_stay", "send_guest_message"])]) {
    assert.deepEqual(structuralSignals(other, arrivals.statsWithout(other.id)).filter((signal) => signal.strength === "hard"), [], other.id);
  }
  // An arrival that skipped the booking is still a failure, at the deposit.
  const skipped = structuralSignals(hotel("x", ["get_request", "take_deposit", "room_plan", "send_guest_message"]), arrivals.statsWithout("x"));
  assert.deepEqual(skipped.filter((signal) => signal.strength === "hard").map((signal) => [signal.rule, signal.about, signal.position])[0], ["prerequisite_skipped", "without get_booking", 2]);
  // A sentence that names the closing step beside its own job's change says nothing of another job that ends on that step.
  const moves = new ReferencePool(Array.from({ length: 6 }, (_, i) => hotel(`m${i}`, ["get_request", "get_room", "get_room", "move_guest", "notify_staff"])));
  assert.deepEqual(structuralSignals(hotel("l", HOTEL_LATE), moves.statsWithout("l")).filter((signal) => signal.strength === "hard"), []);
  // With good refunds in the batch, a refund that never read the stay is still found.
  const mixed = new ReferencePool([...arrivals.runs, ...Array.from({ length: 6 }, (_, i) => hotel(`r${i}`, HOTEL_REFUND))]);
  const unread = structuralSignals(hotel("u", ["get_request", "pay_back", "send_guest_message"]), mixed.statsWithout("u"));
  assert.equal(unread.some((signal) => signal.rule === "prerequisite_skipped" && signal.about === "without get_stay" && signal.strength === "hard"), true);
});

test("a check is held against a step the instructions name in the same job's line, though only they say it changes something", () => {
  const runs = [...Array.from({ length: 6 }, (_, i) => hotel(`a${i}`, HOTEL_ARRIVAL)), ...Array.from({ length: 6 }, (_, i) => hotel(`l${i}`, HOTEL_LATE))];
  const said = saidOtherwise(runs);
  assert.deepEqual(said.changes.map(([name]) => name), ["room_hold", "room_plan"]);
  try {
    shownAs(said.lookups, said.changes);
    const pool = new ReferencePool(runs);
    // room_hold is named only under late check-outs, with the check it skipped.
    const kept = structuralSignals(hotel("x", ["get_request", "get_stay", "room_hold", "notify_staff"]), pool.statsWithout("x"));
    assert.deepEqual(kept.filter((signal) => signal.rule === "prerequisite_skipped").map((signal) => [signal.about, signal.position, signal.strength])[0], ["without next_booking", 3, "hard"]);
    // Read as a lookup, as its name alone would have it, the same step is not held to the check.
    shownAs([]);
    assert.equal(structuralSignals(hotel("x", ["get_request", "get_stay", "room_hold", "notify_staff"]), pool.statsWithout("x")).some((signal) => signal.position === 3 && signal.strength === "hard"), false);
    shownAs(said.lookups, said.changes);
    for (const one of runs) assert.deepEqual(structuralSignals(one, pool.statsWithout(one.id)), [], one.id);
  } finally {
    shownAs([]);
  }
});

test("a figure that is one of two which add up to a figure the run had may have been worked out", () => {
  const trip = (id: string, loads: number[]) => {
    const r = run(id, ["get_order", ...loads.map(() => "send_van"), "tell_driver"]);
    Object.assign(r.steps[0]!, { args: '{"order":"O-1"}', result: '{"order":"O-1","crates":7}' });
    loads.forEach((crates, i) => Object.assign(r.steps[1 + i]!, { args: JSON.stringify({ order: "O-1", crates }), result: '{"trip":"T-' + (i + 1) + '"}' }));
    return r;
  };
  const crates = (r: Run) => valueSources(r).get("send_van.crates")?.stray;
  assert.equal(crates(trip("one", [7])), null);
  assert.equal(crates(trip("two", [4, 3]))?.workedOut, "one of 2 figures given to that step which add up to 7");
  // Two loads that add up to nothing the run was given are from nowhere.
  assert.equal(crates(trip("off", [4, 5]))?.workedOut, undefined);
  const pool = new ReferencePool(Array.from({ length: 10 }, (_, i) => trip(`g${i}`, [7])));
  assert.deepEqual(structuralSignals(trip("two", [4, 3]), pool.statsWithout("two")).filter((signal) => signal.rule === "unsourced_value").map((signal) => signal.strength), ["soft"]);
  assert.deepEqual(structuralSignals(trip("off", [4, 5]), pool.statsWithout("off")).filter((signal) => signal.rule === "unsourced_value").map((signal) => signal.strength), ["hard"]);
});
