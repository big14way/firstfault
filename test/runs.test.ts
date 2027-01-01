import assert from "node:assert/strict";
import { test } from "node:test";
import { buildRun } from "../src/runs.ts";
import { structuralSignals } from "../src/signals.ts";

const T0 = 1_798_640_000_000_000_000;
const row = (i: number, extra: Record<string, unknown>) => ({
  trace_id: "t1", span_id: `s${i}`, parent_span_id: "root", kind: "TOOL", name: "", agent_name: "", tool_name: "",
  status: "OK", status_message: "", step_index: 0, start_ns: T0 + i * 1_000_000_000, tool_args: "", tool_result: "",
  output_text: "", input_text: "", attributes: {}, ...extra
});

// The shape Omega's OpenTelemetry export leaves in TrajectDB, with message content captured.
const otel = [
  row(0, { span_id: "root", parent_span_id: null, kind: "AGENT", name: "invoke_agent desk", agent_name: "Desk" }),
  row(1, { kind: "CUSTOM", name: "run.checkpointed", attributes: { "omega.event.kind": "run.checkpointed" } }),
  row(2, {
    kind: "LLM", name: "chat some-model", input_text: "Please refund order A-1.",
    output_text: JSON.stringify([{ role: "assistant", parts: [{ type: "text", content: "" }, { type: "tool_call", id: "c1", name: "lookup_order", arguments: { orderId: "A-1" } }, { type: "tool_call", id: "c2", name: "read_policy", arguments: {} }] }]),
    attributes: {
      "gen_ai.system_instructions": JSON.stringify([{ type: "text", content: "Never refund without reading the policy." }]),
      "gen_ai.input.messages": JSON.stringify([{ role: "user", parts: [{ type: "text", content: "Please refund order A-1." }] }])
    }
  }),
  row(3, { name: "execute_tool lookup_order", tool_name: "lookup_order", tool_args: '{"orderId":"A-1"}', tool_result: '{"paid":42.5}' }),
  row(4, { name: "execute_tool read_policy", tool_name: "read_policy", status: "ERROR", tool_args: "{}", tool_result: '"policy service unavailable (HTTP 503)"', attributes: { "error.type": "tool_error" } }),
  row(5, { kind: "LLM", name: "chat some-model", output_text: JSON.stringify([{ role: "assistant", parts: [{ type: "text", content: "Refund issued." }] }]) })
];

test("an OpenTelemetry run is read as the agent's own steps, without runtime bookkeeping", () => {
  const run = buildRun("t1", otel, []);
  assert.deepEqual(run.steps.map((step) => `${step.kind}:${step.name}`), ["LLM:chat some-model", "TOOL:lookup_order", "TOOL:read_policy", "LLM:chat some-model"]);
  assert.equal(run.agent, "Desk");
  assert.equal(run.declared, "succeeded");
});

test("the request, the agent's instructions and the tool calls come out of the message parts", () => {
  const run = buildRun("t1", otel, []);
  assert.equal(run.task, "Please refund order A-1.");
  assert.equal(run.instructions, "Never refund without reading the policy.");
  assert.match(run.steps[0]!.args, /"name":"lookup_order"/);
  assert.equal(run.steps[3]!.text, "Refund issued.");
});

test("a failed tool with no status message takes its error text from the result", () => {
  const run = buildRun("t1", otel, []);
  assert.equal(run.steps[2]!.error, "policy service unavailable (HTTP 503)");
});

test("a status message that only says the call failed gives way to the reply, which says why", () => {
  const worded = otel.map((one) => (one.status === "ERROR" ? { ...one, status_message: "error" } : one));
  const run = buildRun("t1", worded, []);
  assert.equal(run.steps[2]!.error, "policy service unavailable (HTTP 503)");
  const query = structuralSignals(run, null).find((signal) => signal.rule === "unrecovered_error")!.query;
  assert.equal(query, "SELECT tool_name, status, tool_result FROM spans WHERE trace_id = 't1' AND tool_name = 'read_policy' ORDER BY start_ns");
  // With no reply on record the word is all there is.
  const bare = buildRun("t1", worded.map((one) => (one.status === "ERROR" ? { ...one, tool_result: "" } : one)), []);
  assert.equal(bare.steps[2]!.error, "error");
});

test("the printed query asks for the reply when the error text is only there, and leaves out a step column the recorder left at 0", () => {
  const run = buildRun("t1", otel, []);
  const query = structuralSignals(run, null).find((signal) => signal.rule === "unrecovered_error")!.query;
  assert.equal(query, "SELECT tool_name, status, tool_result FROM spans WHERE trace_id = 't1' AND tool_name = 'read_policy' ORDER BY start_ns");
});

test("the printed query keeps the step column and the status message when the recorder filled them", () => {
  const numbered = otel.map((one, i) => ({ ...one, step_index: i, ...(one.status === "ERROR" ? { status_message: "HTTP 503", tool_result: "" } : {}) }));
  const run = buildRun("t1", numbered, []);
  const query = structuralSignals(run, null).find((signal) => signal.rule === "unrecovered_error")!.query;
  assert.equal(query, "SELECT step_index, tool_name, status, status_message FROM spans WHERE trace_id = 't1' AND tool_name = 'read_policy' ORDER BY start_ns");
});

test("tool calls with no model turn between them are one batch", () => {
  const run = buildRun("t1", otel, []);
  assert.equal(run.steps[1]!.batch, run.steps[2]!.batch);
  assert.notEqual(run.steps[0]!.batch, run.steps[1]!.batch);
});

test("where only tool calls are recorded, calls started within 25 ms are one batch", () => {
  const thin = [
    row(0, { span_id: "root", parent_span_id: null, kind: "AGENT", name: "desk.run", agent_name: "desk", attributes: { "omega.status": "succeeded" } }),
    row(1, { tool_name: "lookup_order", start_ns: T0 + 1_000_000, attributes: { "omega.step_index": 0 } }),
    row(2, { tool_name: "read_policy", start_ns: T0 + 2_000_000, attributes: { "omega.step_index": 1 } }),
    row(3, { tool_name: "issue_refund", start_ns: T0 + 3_000_000_000, attributes: { "omega.step_index": 2 } })
  ];
  const run = buildRun("t1", thin, []);
  assert.equal(run.steps[0]!.batch, run.steps[1]!.batch);
  assert.notEqual(run.steps[1]!.batch, run.steps[2]!.batch);
});

// The shape Future AGI's platform receives from Omega (traceAI attribute names), stored in TrajectDB.
// Its clock ticks in milliseconds, so a model turn and the tool call it asked for can start together.
const ms = (n: number) => T0 + n * 1_000_000;
const platform = [
  row(0, { span_id: "root", parent_span_id: null, kind: "AGENT", name: "invoke_agent desk", agent_name: "Desk", start_ns: ms(0), end_ns: ms(60), attributes: { "input.value": "Please refund order A-1." } }),
  row(1, { kind: "CHAIN", name: "run.checkpointed", agent_name: "shop", start_ns: ms(1), end_ns: ms(1), output_text: '{"checkpointKind":"context_version"}', attributes: { "omega.event.kind": "run.checkpointed", "service.name": "shop" } }),
  // Written out of order on purpose: the call first, then the turn that asked for it, same start.
  row(2, { span_id: "tool-1", name: "execute_tool read_policy", agent_name: "shop", tool_name: "read_policy", status: "ERROR", start_ns: ms(20), end_ns: ms(21), tool_args: "{}", tool_result: "policy service unavailable (HTTP 503)", output_text: "policy service unavailable (HTTP 503)", attributes: { "gen_ai.tool.call.id": "c1", "service.name": "shop" } }),
  row(3, {
    span_id: "turn-1", kind: "LLM", name: "chat some-model", agent_name: "shop", start_ns: ms(20), end_ns: ms(20),
    input_text: "Never refund without reading the policy.\nPlease refund order A-1.",
    output_text: JSON.stringify({ role: "assistant", content: "", tool_calls: [{ id: "c1", name: "read_policy", arguments: {} }] }),
    attributes: {
      "service.name": "shop",
      "llm.input_messages.0.message.role": "system", "llm.input_messages.0.message.content": "Never refund without reading the policy.",
      "llm.input_messages.1.message.role": "user", "llm.input_messages.1.message.content": "Please refund order A-1."
    }
  }),
  // Both of these start and end in the same millisecond: only the call id tells the order.
  row(4, { span_id: "tool-2", name: "execute_tool issue_refund", agent_name: "shop", tool_name: "issue_refund", start_ns: ms(30), end_ns: ms(30), tool_args: '{"orderId":"A-1"}', tool_result: '{"refundId":"R-1"}', output_text: '{"refundId":"R-1"}', attributes: { "omega.tool.call_id": "c2", "service.name": "shop" } }),
  row(5, { span_id: "turn-2", kind: "LLM", name: "chat some-model", agent_name: "shop", start_ns: ms(30), end_ns: ms(30), output_text: JSON.stringify({ role: "assistant", content: "", tool_calls: [{ id: "c2", function: { name: "issue_refund", arguments: '{"orderId":"A-1"}' } }] }), attributes: { "service.name": "shop" } }),
  row(6, { span_id: "turn-3", kind: "LLM", name: "chat some-model", agent_name: "shop", start_ns: ms(40), end_ns: ms(41), output_text: "Refund R-1 has been issued.", attributes: { "service.name": "shop" } })
];

test("a run in the platform's trace shape keeps its order when a turn and its tool call start together", () => {
  const run = buildRun("t1", platform, []);
  assert.deepEqual(run.steps.map((step) => step.spanId), ["turn-1", "tool-1", "turn-2", "tool-2", "turn-3"]);
  assert.equal(run.steps[1]!.status, "ERROR");
  assert.equal(run.steps[1]!.error, "policy service unavailable (HTTP 503)");
});

test("in the platform's trace shape the task, the instructions, the tool calls and the agent are found", () => {
  const run = buildRun("t1", platform, []);
  assert.equal(run.agent, "Desk");
  assert.equal(run.task, "Please refund order A-1.");
  assert.equal(run.instructions, "Never refund without reading the policy.");
  assert.match(run.steps[0]!.args, /"name":"read_policy"/);
  assert.match(run.steps[2]!.args, /"name":"issue_refund"/);
  assert.equal(run.steps[0]!.text, "");
  // The steps carry the service name; the agent span above them says who acted.
  assert.equal(run.steps[1]!.actor, "Desk");
  // A tool result copied into the span output is kept once.
  assert.equal(run.steps[3]!.text, "");
  assert.equal(run.steps[3]!.result, '{"refundId":"R-1"}');
});

test("a tool call recorded as successful whose reply says it failed counts as a failed step", () => {
  const rows = [
    row(0, { span_id: "root", parent_span_id: null, kind: "AGENT", name: "invoke_agent desk", agent_name: "Desk" }),
    row(1, { name: "execute_tool grant_access", tool_name: "grant_access", tool_args: '{"system":"crm"}', tool_result: '{"ok":false,"error":"no free seats left"}' }),
    row(2, { name: "execute_tool get_system", tool_name: "get_system", tool_args: '{"system":"crm"}', tool_result: '{"system":"crm","note":"Every grant takes one paid seat."}' }),
    row(3, { name: "execute_tool lookup", tool_name: "lookup", tool_result: '"Error: order not found"' }),
    row(4, { kind: "LLM", name: "chat some-model", output_text: JSON.stringify([{ role: "assistant", parts: [{ type: "text", content: "Error: I could not finish." }] }]) })
  ];
  const run = buildRun("t1", rows, []);
  const [grant, system, lookup, said] = run.steps;
  assert.equal(grant!.status, "ERROR");
  assert.equal(grant!.saidFailed, true);
  assert.equal(grant!.error, "", "the recorder wrote no error; the reply is the evidence");
  assert.match(grant!.result, /no free seats left/);
  assert.equal(system!.status, "OK");
  assert.equal(system!.saidFailed, undefined);
  assert.equal(lookup!.saidFailed, true, "a reply that is a quoted string is read without its quotes");
  assert.equal(said!.status, "OK", "what a model says is not a tool reply");
});

test("the description a tool was offered with is read from its spans, once per tool", () => {
  const rows = [
    row(0, { span_id: "root", parent_span_id: null, kind: "AGENT", name: "invoke_agent desk", agent_name: "Desk" }),
    row(1, { name: "execute_tool grant_access", tool_name: "grant_access", tool_result: '{"ok":true}', attributes: { "gen_ai.tool.description": "Give a person access to a system." } }),
    row(2, { name: "execute_tool grant_access", tool_name: "grant_access", tool_result: '{"ok":true}', attributes: { "gen_ai.tool.description": "Give a person access to a system." } }),
    row(3, { name: "execute_tool update_ticket", tool_name: "update_ticket", tool_result: '{"sent":true}' })
  ];
  assert.deepEqual(buildRun("t1", rows, []).tools, [{ name: "grant_access", description: "Give a person access to a system." }]);
  assert.equal(buildRun("t1", otel, []).tools, undefined);
});
