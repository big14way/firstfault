import assert from "node:assert/strict";
import { test } from "node:test";
import { buildRun } from "../src/runs.ts";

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
