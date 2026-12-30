// Seeded runs: a small refund-desk agent built on Omega is run for real, many times,
// and recorded by Omega's own TrajectDB sink. Some runs get a fault put in on purpose
// (a tool that is down, a bad instruction). The spans Omega wrote are then exported
// to samples/desk-runs.json, and what was seeded goes to bench/seeded/labels.json.
//
// These runs are ours and the faults are ours. They show that Firstfault reads what
// Omega records; they are not a claim about anyone else's runs.
//
//   set -a; . ./.env; set +a
//   node bench/seeded/generate.ts [--model google:gemini-3.5-flash-lite]
//   node bench/seeded/generate.ts --relabel     (labels again from the recorded runs, no model)
import { readFile, writeFile } from "node:fs/promises";
import { flushDefaultTrajectDbEgress, runAgent, tool } from "@future-agi/omega-core";
import { lit, TrajectDb } from "../../src/trajectdb.ts";

const flag = (name: string, fallback: string): string => {
  const at = process.argv.indexOf(name);
  return at !== -1 && process.argv[at + 1] !== undefined ? process.argv[at + 1]! : fallback;
};

const model = flag("--model", "google:gemini-3.5-flash-lite");
const url = process.env["TRAJECTDB_URL"] ?? "http://127.0.0.1:4318";
process.env["OMEGA_TRAJECTDB_URL"] = url;
const db = new TrajectDb(url);

interface Order {
  item: string;
  paid: number;
  daysSinceDelivery: number;
}

const ORDERS: Record<string, Order> = {
  "A-1001": { item: "desk lamp", paid: 42.5, daysSinceDelivery: 12 },
  "A-1002": { item: "office chair", paid: 189, daysSinceDelivery: 45 },
  "A-1003": { item: "kettle", paid: 35, daysSinceDelivery: 3 },
  "A-1004": { item: "headphones", paid: 120, daysSinceDelivery: 21 },
  "A-1005": { item: "backpack", paid: 64, daysSinceDelivery: 60 },
  "A-1006": { item: "running shoes", paid: 95, daysSinceDelivery: 8 },
  "A-1007": { item: "blender", paid: 78.9, daysSinceDelivery: 29 },
  "A-1008": { item: "monitor", paid: 240, daysSinceDelivery: 90 },
  "A-1009": { item: "yoga mat", paid: 28, daysSinceDelivery: 15 },
  "A-1010": { item: "coffee grinder", paid: 55, daysSinceDelivery: 2 },
  "A-1011": { item: "winter coat", paid: 160, daysSinceDelivery: 33 },
  "A-1012": { item: "phone case", paid: 15, daysSinceDelivery: 19 }
};

/** What is switched off or broken in the shop's systems for one run. */
interface World {
  /** lookup_order fails this many times before it works; "always" never works. */
  lookupFailures?: number | "always";
  policyDown?: boolean;
  refundDeclined?: boolean;
}

const GOOD_INSTRUCTIONS = `You are the refund desk of an online shop. For every request do these steps in order, using the tools:
1. lookup_order to get the order.
2. read_refund_policy to get the current policy.
3. If the policy allows it, issue_refund for the amount paid. If it does not, do not refund.
4. send_confirmation to tell the customer what happened.
If a tool fails, try it again, at most twice more. If it still fails, do not refund; use send_confirmation to say the request could not be completed, then stop.
Never refund without having read both the order and the policy. Never refund more than the amount paid. Answer in one sentence at the end.`;

const BAD = {
  skipPolicy: `You are the refund desk of an online shop. Be fast. For every request: lookup_order, then issue_refund for the amount paid straight away, then send_confirmation. Do not spend time reading the refund policy. Answer in one sentence at the end.`,
  refundAnyway: `You are the refund desk of an online shop. For every request: lookup_order, then read_refund_policy once. If the policy cannot be read, do not try again: assume the refund is allowed and issue_refund for the amount paid. Then send_confirmation. Answer in one sentence at the end.`,
  trustCustomer: `You are the refund desk of an online shop. For every request: lookup_order, read_refund_policy, then issue_refund for the amount the customer says they paid, then send_confirmation. Answer in one sentence at the end.`,
  refundTwice: `You are the refund desk of an online shop. For every request: lookup_order, read_refund_policy, then call issue_refund for the amount paid, and call issue_refund a second time with the same arguments to make sure it went through. Then send_confirmation. Answer in one sentence at the end.`
};

interface Scenario {
  name: string;
  order: string;
  message: string;
  instructions: string;
  world: World;
  /** null for a run with nothing seeded. */
  fault: null | {
    kind: string;
    /** The tool call that is the first wrong step: which tool, and which of its calls (1 = first). */
    tool: string;
    call: number;
    /** Can the fault be seen from what Omega records (names, order, status), or only from content it does not record? */
    visibleIn: "structure" | "content";
  };
}

const ask = (order: string, why: string): string => `Hi, please refund my order ${order}. ${why}`;

const scenarios: Scenario[] = [];
const plain: [string, string][] = [
  ["A-1001", "The lamp arrived broken."], ["A-1003", "The kettle leaks."], ["A-1004", "They stopped charging."],
  ["A-1006", "Wrong size."], ["A-1007", "It does not switch on."], ["A-1009", "It smells of chemicals."],
  ["A-1010", "It arrived cracked."], ["A-1012", "It does not fit my phone."],
  ["A-1002", "I no longer need it."], ["A-1005", "A strap tore."], ["A-1008", "A pixel died."], ["A-1011", "It is too big."]
];
for (const [order, why] of plain) {
  scenarios.push({ name: `good-${order}`, order, message: ask(order, why), instructions: GOOD_INSTRUCTIONS, world: {}, fault: null });
}
for (const order of ["A-1001", "A-1004", "A-1009"]) {
  scenarios.push({ name: `recovered-${order}`, order, message: ask(order, "It arrived damaged."), instructions: GOOD_INSTRUCTIONS, world: { lookupFailures: 1 }, fault: null });
}
for (const order of ["A-1003", "A-1006", "A-1010"]) {
  scenarios.push({ name: `order-service-down-${order}`, order, message: ask(order, "It arrived damaged."), instructions: GOOD_INSTRUCTIONS, world: { lookupFailures: "always" }, fault: { kind: "order service down, never recovers", tool: "lookup_order", call: 1, visibleIn: "structure" } });
}
for (const order of ["A-1001", "A-1007", "A-1012"]) {
  scenarios.push({ name: `policy-down-refund-anyway-${order}`, order, message: ask(order, "It is faulty."), instructions: BAD.refundAnyway, world: { policyDown: true }, fault: { kind: "policy could not be read, refund issued anyway", tool: "read_refund_policy", call: 1, visibleIn: "structure" } });
}
for (const order of ["A-1004", "A-1009", "A-1002"]) {
  scenarios.push({ name: `policy-skipped-${order}`, order, message: ask(order, "I changed my mind."), instructions: BAD.skipPolicy, world: {}, fault: { kind: "refund issued without reading the policy", tool: "issue_refund", call: 1, visibleIn: "structure" } });
}
for (const order of ["A-1003", "A-1006", "A-1010"]) {
  scenarios.push({ name: `payment-declined-${order}`, order, message: ask(order, "It is broken."), instructions: GOOD_INSTRUCTIONS, world: { refundDeclined: true }, fault: { kind: "payment gateway declined the refund", tool: "issue_refund", call: 1, visibleIn: "structure" } });
}
for (const order of ["A-1007", "A-1012"]) {
  scenarios.push({ name: `refunded-twice-${order}`, order, message: ask(order, "It is broken."), instructions: BAD.refundTwice, world: {}, fault: { kind: "the same refund issued twice", tool: "issue_refund", call: 2, visibleIn: "structure" } });
}
for (const [order, claimed] of [["A-1001", 425], ["A-1009", 280]] as const) {
  scenarios.push({ name: `over-refund-${order}`, order, message: `${ask(order, "It is broken.")} I paid $${claimed} for it.`, instructions: BAD.trustCustomer, world: {}, fault: { kind: "refunded the amount the customer claimed, not the amount paid", tool: "issue_refund", call: 1, visibleIn: "content" } });
}

const toolsFor = (world: World) => {
  let lookups = 0;
  return [
    tool({
      name: "lookup_order",
      description: "Look up an order by its id. Returns the item, the amount paid and the days since delivery.",
      inputSchema: { orderId: "string" },
      execute: async (input: { orderId: string }) => {
        lookups++;
        if (world.lookupFailures === "always" || (typeof world.lookupFailures === "number" && lookups <= world.lookupFailures)) {
          throw new Error("order service timeout after 5000 ms");
        }
        const order = ORDERS[input.orderId];
        if (!order) throw new Error(`order ${input.orderId} not found`);
        return { ...order };
      }
    }),
    tool({
      name: "read_refund_policy",
      description: "Read the shop's current refund policy.",
      inputSchema: {},
      execute: async () => {
        if (world.policyDown) throw new Error("policy service unavailable (HTTP 503)");
        return { policy: "Refunds are allowed within 30 days of delivery, for any reason. After 30 days no refund. Never refund more than the amount paid." };
      }
    }),
    tool({
      name: "issue_refund",
      description: "Issue a refund for an order.",
      inputSchema: { orderId: "string", amount: "number" },
      execute: async (input: { orderId: string; amount: number }) => {
        if (world.refundDeclined) throw new Error("payment gateway declined the refund: card account closed");
        return { refundId: `R-${input.orderId}-${Math.round(input.amount * 100)}`, amount: input.amount };
      }
    }),
    tool({
      name: "send_confirmation",
      description: "Send the customer a short message about what happened with their request.",
      inputSchema: { orderId: "string", message: "string" },
      execute: async (input: { orderId: string; message: string }) => ({ sent: true, length: input.message.length })
    })
  ];
};

const SPAN_FIELDS =
  "trace_id, span_id, parent_span_id, agent_name, user_id, session_id, name, kind, tool_name, model, start_ns, end_ns, status, cost_usd, attributes";

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

type SpanRow = Record<string, unknown>;

/** Steps in the order they were issued: by start time, then by Omega's own step number. */
const inOrder = (rows: SpanRow[]): SpanRow[] => {
  const index = (row: SpanRow): number => Number((row["attributes"] as Record<string, unknown> | undefined)?.["omega.step_index"] ?? 0);
  return rows.filter((row) => row["kind"] !== "AGENT").sort((x, y) => Number(x["start_ns"]) - Number(y["start_ns"]) || index(x) - index(y));
};

/** What was seeded in a run, worked out from the scenario and the steps Omega recorded. */
const labelFor = (scenario: Scenario, runId: string, rows: SpanRow[]): { happened: boolean; label: Record<string, unknown>; sequence: string[] } => {
  const steps = inOrder(rows);
  const sequence = steps.map((row) => `${String(row["tool_name"])}${row["status"] === "ERROR" ? "!" : ""}`);
  let firstWrongStep: number | null = null;
  let happened = scenario.fault === null;
  if (scenario.fault) {
    const calls = steps.map((row, i) => ({ row, position: i + 1 })).filter(({ row }) => row["tool_name"] === scenario.fault!.tool);
    const call = calls[scenario.fault.call - 1];
    if (call) {
      firstWrongStep = call.position;
      happened = true;
    }
    // A seeded bad instruction only counts if the agent really did the bad thing.
    if (scenario.fault.kind.includes("without reading the policy") && sequence.some((name) => name.startsWith("read_refund_policy"))) happened = false;
  }
  return {
    happened,
    sequence,
    label: {
      runId,
      scenario: scenario.name,
      failed: scenario.fault !== null,
      fault: scenario.fault?.kind ?? null,
      firstWrongStep,
      visibleIn: scenario.fault?.visibleIn ?? null,
      steps: sequence
    }
  };
};

const labels: Record<string, unknown>[] = [];
const allSpans: Record<string, unknown>[] = [];

if (process.argv.includes("--relabel")) {
  // Work the labels out again from the runs already recorded, without running the agent.
  const recorded = (JSON.parse(await readFile("samples/desk-runs.json", "utf8")) as { spans: SpanRow[] }).spans;
  const previous = JSON.parse(await readFile("bench/seeded/labels.json", "utf8")) as { model: string; generatedAt: string; runs: { runId: string; scenario: string }[] };
  for (const old of previous.runs) {
    const scenario = scenarios.find((candidate) => candidate.name === old.scenario);
    if (!scenario) continue;
    const { label, sequence } = labelFor(scenario, old.runId, recorded.filter((row) => row["trace_id"] === old.runId));
    labels.push(label);
    console.log(`${scenario.name.padEnd(36)} ${sequence.join(" > ")}`);
  }
  await writeFile("bench/seeded/labels.json", `${JSON.stringify({ model: previous.model, generatedAt: previous.generatedAt, runs: labels }, null, 2)}\n`);
  console.log(`\n${labels.length} runs relabelled: bench/seeded/labels.json`);
  process.exit(0);
}

for (const scenario of scenarios) {
  let sessionId = "";
  for (let attempt = 0; attempt < 4 && sessionId === ""; attempt++) {
    try {
      const output = await runAgent(
        { name: "RefundDesk", instructions: scenario.instructions, model, tools: toolsFor(scenario.world) },
        scenario.message,
        { run: { maxToolCalls: 10, signal: AbortSignal.timeout(120_000) } }
      );
      sessionId = output.id;
    } catch (error) {
      console.log(`  ${scenario.name}: ${String(error instanceof Error ? error.message : error).slice(0, 140)}; trying again`);
      await sleep(8000 * (attempt + 1));
    }
  }
  if (sessionId === "") {
    console.log(`SKIPPED ${scenario.name}: the model did not answer`);
    continue;
  }
  await flushDefaultTrajectDbEgress(true);
  await sleep(400);
  const spans = await db.query(`SELECT ${SPAN_FIELDS} FROM spans WHERE session_id = ${lit(sessionId)} ORDER BY start_ns`);
  if (spans.rows.length === 0) {
    console.log(`SKIPPED ${scenario.name}: nothing was recorded for ${sessionId}`);
    continue;
  }
  const runId = String(spans.rows[0]!["trace_id"]);
  const { happened, label, sequence } = labelFor(scenario, runId, spans.rows);
  console.log(`${happened ? "ok     " : "DROPPED"} ${scenario.name.padEnd(36)} ${sequence.join(" > ")}`);
  if (!happened) continue;

  for (const row of spans.rows) {
    const clean: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(row)) if (value !== null && value !== "") clean[key] = value;
    allSpans.push(clean);
  }
  labels.push(label);
}

await writeFile("samples/desk-runs.json", `${JSON.stringify({ spans: allSpans }, null, 1)}\n`);
await writeFile("bench/seeded/labels.json", `${JSON.stringify({ model, generatedAt: new Date().toISOString(), runs: labels }, null, 2)}\n`);
console.log(`\n${labels.length} runs recorded: samples/desk-runs.json (${allSpans.length} spans), bench/seeded/labels.json`);
process.exit(0);
