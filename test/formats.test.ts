import assert from "node:assert/strict";
import { test } from "node:test";
import { convert, parseInput, resultLooksFailed } from "../src/formats.ts";
import { buildRun } from "../src/runs.ts";

test("TrajectDB spans pass through unchanged", () => {
  const spans = [
    { trace_id: "t1", span_id: "a", name: "run", kind: "AGENT" },
    { trace_id: "t1", span_id: "b", parent_span_id: "a", name: "lookup", kind: "TOOL", tool_name: "lookup", status: "ERROR" }
  ];
  const out = convert({ spans });
  assert.equal(out.format, "trajectdb-spans");
  assert.deepEqual(out.spans, spans);
  assert.deepEqual(out.runIds, ["t1"]);
});

test("one span per line is read", () => {
  const raw = '{"trace_id":"t1","span_id":"a","name":"x","kind":"TOOL"}\n{"trace_id":"t2","span_id":"b","name":"y","kind":"TOOL"}\n';
  assert.deepEqual(convert(parseInput(raw)).runIds, ["t1", "t2"]);
});

test("OpenTelemetry JSON is forwarded as it is", () => {
  const body = { resourceSpans: [{ scopeSpans: [{ spans: [{ traceId: "abc", spanId: "1", name: "x" }] }] }] };
  const out = convert(body);
  assert.equal(out.format, "otlp");
  assert.deepEqual(out.otlp, [body]);
  assert.deepEqual(out.runIds, ["abc"]);
});

test("a run written as chat messages becomes one step per message", () => {
  const out = convert([
    {
      id: "r1",
      messages: [
        { role: "system", content: "Refunds within 30 days only." },
        { role: "user", content: "Refund order 7" },
        { role: "assistant", content: "", tool_calls: [{ id: "c1", function: { name: "lookup_order", arguments: '{"id":"7"}' } }] },
        { role: "tool", tool_call_id: "c1", content: '{"error":"order not found"}' },
        { role: "assistant", content: "Your refund is done." }
      ]
    }
  ]);
  assert.equal(out.format, "run-list");
  const steps = out.spans.filter((span) => span.kind !== "AGENT");
  assert.equal(steps.length, 5);
  assert.deepEqual(steps.map((span) => span.step_index), [0, 1, 2, 3, 4]);
  const tool = steps[3]!;
  assert.equal(tool.kind, "TOOL");
  assert.equal(tool.tool_name, "lookup_order");
  assert.equal(tool.tool_args, '{"id":"7"}');
  assert.equal(tool.status, "ERROR");
});

test("answer fields never reach the spans", () => {
  const out = convert([
    {
      question_ID: "q1",
      question: "How many?",
      ground_truth: "SECRET-ANSWER",
      mistake_agent: "Verifier",
      mistake_step: "1",
      mistake_reason: "SECRET-REASON",
      is_correct: false,
      history: [
        { role: "assistant", name: "Planner", content: "Plan." },
        { role: "assistant", name: "Verifier", content: "Looks right." }
      ]
    }
  ]);
  const written = JSON.stringify(out.spans);
  assert.ok(!written.includes("SECRET"));
  assert.ok(!written.includes("mistake"));
  assert.deepEqual(out.labels.get("q1"), { stepIndex: 1, failed: true, actor: "Verifier", reason: "SECRET-REASON" });
});

test("a reward field is kept as a label, not as the run's own status", () => {
  const out = convert([{ task_id: 3, reward: 0, traj: [{ role: "user", content: "hi" }] }]);
  assert.equal(out.labels.get("3")?.failed, true);
  const root = out.spans.find((span) => span.kind === "AGENT")!;
  assert.equal(root.status, "UNSET");
});

test("failed tool results are recognised narrowly", () => {
  assert.equal(resultLooksFailed("exitcode: 1 (execution failed)\nTraceback"), true);
  assert.equal(resultLooksFailed("exitcode: 0 (execution succeeded)\nCode output: error rate 3%"), false);
  assert.equal(resultLooksFailed('{"error":"not found"}'), true);
  assert.equal(resultLooksFailed('{"errors":[],"items":[1]}'), false);
  assert.equal(resultLooksFailed("The page mentions an error budget."), false);
});

test("runs read back keep recorded step numbers and skip the agent span", () => {
  const out = convert([{ id: "r1", steps: [{ tool: "a", result: "1" }, { tool: "b", result: "2" }] }]);
  const rows = out.spans.map((span) => ({ ...span, parent_span_id: span.parent_span_id ?? "" }));
  const built = buildRun("r1", rows as unknown as Record<string, unknown>[], []);
  assert.equal(built.steps.length, 2);
  assert.deepEqual(built.steps.map((step) => [step.position, step.recordedIndex, step.name]), [[1, 0, "a"], [2, 1, "b"]]);
  assert.equal(built.rich, true);
});

test("a turn with role user but an agent's name is that agent's step, not the user's", () => {
  const converted = convert([
    {
      id: "chat-1",
      history: [
        { role: "user", content: "How many medals did the team win?" },
        { role: "user", name: "Data_Expert", content: "I will assume the figures are 3, 4 and 5 and add them up." },
        { role: "assistant", name: "Checker", content: "The total is 12." }
      ]
    }
  ]);
  const steps = converted.spans.filter((span) => span.kind !== "AGENT");
  assert.deepEqual(steps.map((span) => span.kind), ["CUSTOM", "LLM", "LLM"]);
  assert.equal(steps[1]!.agent_name, "Data_Expert");
});
