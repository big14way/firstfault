import assert from "node:assert/strict";
import { test } from "node:test";
import { convert, parseInput, parseLines, resultLooksFailed, replyBeforeCall, underProject } from "../src/formats.ts";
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

test("a reply to a step named for opening a thing is stored as recorded: whether it opened a new one is settled when the runs are checked", () => {
  const one = (name: string, reply: string) =>
    convert([{ id: "r1", messages: [
      { role: "user", content: "Please handle C-7." },
      { role: "assistant", content: "", tool_calls: [{ id: "c1", function: { name, arguments: '{"case":"C-7"}' } }] },
      { role: "tool", tool_call_id: "c1", content: reply }
    ] }]).spans.find((span) => span.kind === "TOOL")!;
  // "rejected" may describe the case that was read, so the loader does not call the step failed.
  assert.equal(one("open_case", '{"case":"C-7","status":"rejected"}').status, "OK");
  // A reply that says the call itself failed is a failure whatever the step does.
  assert.equal(one("open_case", '{"error":"case not found"}').status, "ERROR");
  // A step that changes something by its verb is read as before.
  assert.equal(one("close_case", '{"case":"C-7","status":"rejected"}').status, "ERROR");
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

test("a failure written in a reply is read in the forms tools use, and what a lookup found is not taken for one", () => {
  for (const reply of ['{"errors": ["locked"]}', '{"success": false}', '{"error": true, "message": "locked"}', '{"code": 500, "message": "Internal Server Error"}',
    '{"statusCode": 503}', '{"status": 404, "detail": "no such order"}', '"HTTP 500 Internal Server Error"', "HTTP/1.1 502 Bad Gateway", "503 Service Unavailable",
    '"Failed to save: record locked"', "Failure: record locked", "Request failed: timeout"]) {
    assert.equal(resultLooksFailed(reply), true, reply);
  }
  for (const reply of ['{"code": 500, "name": "Widget"}', '{"status": 200, "items": []}', "500 units in stock", "The upload failed twice last week.", '{"errors": []}',
    '{"status": "failed", "reason": "card declined"}', '{"state": "error"}', '{"saved": false}', '{"sent": false, "draft": true}']) {
    assert.equal(resultLooksFailed(reply), false, reply);
  }
  // From a tool that changes something, the same words are about the call itself.
  for (const reply of ['{"status": "failed", "reason": "locked"}', '{"status": "error", "message": "locked"}', '{"saved": false}', '{"sent": false}', '{"outcome": "failure"}']) {
    assert.equal(resultLooksFailed(reply, true), true, reply);
  }
  for (const reply of ['{"status": "queued"}', '{"saved": true}', '{"state": "running"}', '{"approved": false}']) {
    assert.equal(resultLooksFailed(reply, true), false, reply);
  }
});

test("a reply that says a change was not made marks the step failed; the same reply from a lookup does not", () => {
  const out = convert([
    {
      id: "r1",
      messages: [
        { role: "user", content: "Record 86 for sample S-1 and tell me the payment state." },
        { role: "assistant", content: "", tool_calls: [{ id: "c1", function: { name: "record_result", arguments: '{"sample":"S-1","value":86}' } }] },
        { role: "tool", tool_call_id: "c1", content: '{"saved": false}' },
        { role: "assistant", content: "", tool_calls: [{ id: "c2", function: { name: "get_payment", arguments: '{"id":"P-1"}' } }] },
        { role: "tool", tool_call_id: "c2", content: '{"status": "failed", "reason": "card declined"}' },
        { role: "assistant", content: "Recorded. The payment failed: card declined." }
      ]
    }
  ]);
  const tools = out.spans.filter((span) => span.kind === "TOOL");
  assert.deepEqual(tools.map((span) => [span.tool_name, span.status]), [["record_result", "ERROR"], ["get_payment", "OK"]]);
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

// OpenTelemetry in the spellings files come in. One small trace, written five ways.
const otelSpan = { traceId: "aa11", spanId: "01", name: "execute_tool lookup", startTimeUnixNano: "1798641855485000000", endTimeUnixNano: "1798641855985000000", attributes: [{ key: "gen_ai.tool.name", value: { stringValue: "lookup" } }], status: { code: 2, message: "boom" }, events: [{ name: "exception", timeUnixNano: "1798641855885000000", attributes: [] }] };
const otelBody = (spans: unknown[]) => ({ resourceSpans: [{ resource: { attributes: [{ key: "service.name", value: { stringValue: "desk" } }] }, scopeSpans: [{ spans }] }] });
const spansOf = (body: unknown): Record<string, unknown>[] =>
  (body as { resourceSpans: { scopeSpans: { spans: Record<string, unknown>[] }[] }[] }).resourceSpans.flatMap((resource) => resource.scopeSpans.flatMap((scope) => scope.spans));

test("one OpenTelemetry export per line is read as OpenTelemetry", () => {
  const second = { ...otelSpan, traceId: "bb22" };
  const converted = convert(parseInput(`${JSON.stringify(otelBody([otelSpan]))}\n${JSON.stringify(otelBody([second]))}\n`));
  assert.equal(converted.format, "otlp");
  assert.equal(converted.otlp.length, 2);
  assert.deepEqual(converted.runIds, ["aa11", "bb22"]);
});

test("OpenTelemetry with the protobuf field names is rewritten to the names TrajectDB reads", () => {
  const snake = { resource_spans: [{ resource: { attributes: [{ key: "service.name", value: { string_value: "desk" } }] }, scope_spans: [{ spans: [{ trace_id: "aa11", span_id: "01", parent_span_id: "", name: "x", start_time_unix_nano: "5", end_time_unix_nano: "6", attributes: [{ key: "gen_ai.tool.name", value: { string_value: "lookup" } }], status: { code: "STATUS_CODE_ERROR" } }] }] }] };
  const converted = convert(snake);
  assert.equal(converted.format, "otlp");
  assert.deepEqual(converted.runIds, ["aa11"]);
  const span = spansOf(converted.otlp[0])[0]!;
  assert.equal(span["spanId"], "01");
  assert.equal(span["startTimeUnixNano"], "5");
  assert.equal("parentSpanId" in span, false, "an empty parent id is left out");
  assert.deepEqual(span["attributes"], [{ key: "gen_ai.tool.name", value: { stringValue: "lookup" } }], "attribute names are content and are not rewritten");
  assert.deepEqual(span["status"], { code: 2 });
});

test("a bare list of OpenTelemetry spans is one export, and a span with events is never taken for a run", () => {
  for (const input of [[otelSpan], { spans: [otelSpan] }]) {
    const converted = convert(input);
    assert.equal(converted.format, "otlp");
    assert.deepEqual(converted.runIds, ["aa11"]);
    assert.equal(converted.spans.length, 0);
    assert.equal(spansOf(converted.otlp[0])[0]!["name"], "execute_tool lookup");
  }
});

test("flat spans from a table export are rewritten: attributes, dates, status, parent, resource", () => {
  const flat = { trace_id: "aa11", span_id: "02", parent_id: "01", name: "chat", start_time: "2026-12-30T16:00:00.250Z", end_time: 1798646400.5, status: "ERROR", kind: "LLM", attributes: { "gen_ai.usage.input_tokens": 12, "llm.cost": 0.5, ok: true, tags: ["a"], "gen_ai.operation.name": "chat" }, resource_attributes: { "service.name": "desk" } };
  const converted = convert(parseInput(JSON.stringify(flat)));
  assert.equal(converted.format, "otlp");
  const body = converted.otlp[0] as { resourceSpans: { resource: { attributes: unknown[] } }[] };
  assert.deepEqual(body.resourceSpans[0]!.resource.attributes, [{ key: "service.name", value: { stringValue: "desk" } }]);
  const span = spansOf(body)[0]!;
  assert.equal(span["traceId"], "aa11");
  assert.equal(span["parentSpanId"], "01");
  assert.equal(span["startTimeUnixNano"], "1798646400250000000");
  assert.equal(span["endTimeUnixNano"], "1798646400500000000");
  assert.deepEqual(span["status"], { code: 2 });
  assert.equal("kind" in span, false);
  assert.deepEqual(span["attributes"], [
    { key: "gen_ai.usage.input_tokens", value: { intValue: "12" } },
    { key: "llm.cost", value: { doubleValue: 0.5 } },
    { key: "ok", value: { boolValue: true } },
    { key: "tags", value: { arrayValue: { values: [{ stringValue: "a" }] } } },
    { key: "gen_ai.operation.name", value: { stringValue: "chat" } },
    { key: "span.kind", value: { stringValue: "LLM" } }
  ]);
});

test("traces that hold their spans hand the trace id down to them", () => {
  const { traceId: _dropped, ...withoutId } = otelSpan;
  const converted = convert({ traces: [{ traceId: "cc33", spans: [withoutId] }] });
  assert.equal(converted.format, "otlp");
  assert.deepEqual(converted.runIds, ["cc33"]);
});

test("TrajectDB's own spans are still written as they are, attributes object and all", () => {
  const native = { trace_id: "t1", span_id: "s1", name: "lookup", kind: "TOOL", start_ns: 1, end_ns: 2, attributes: { "gen_ai.tool.name": "lookup" } };
  const converted = convert(parseInput(JSON.stringify(native)));
  assert.equal(converted.format, "trajectdb-spans");
  assert.deepEqual(converted.spans, [native]);
});

test("a control run's instructions are reworded without touching what they ask for", async () => {
  const { reword } = await import("../bench/seeded/reword.ts");
  const given = "You are the refund desk of an online shop. For every request do these steps in order, using the tools:\n1. lookup_order to get the order.\n2. read_refund_policy to get the current policy.\n4. send_confirmation to tell the customer what happened.\nIf a tool fails, try it again, at most twice more. If it still fails, do not refund; use send_confirmation to say the request could not be completed, then stop.\nAnswer in one sentence at the end.";
  const other = reword(given);
  assert.notEqual(other, given);
  // Every tool name, step number and condition is still there.
  for (const kept of ["lookup_order", "read_refund_policy", "send_confirmation", "1. ", "2. ", "4. ", "do not refund", "could not be completed"]) assert.ok(other.includes(kept), kept);
  assert.match(other, /^You work as the refund desk/);
  assert.match(other, /tell the client what happened/);
  assert.equal(reword("Nothing here to swap."), "Nothing here to swap.");
});

test("the system message a list of messages opens with is read as the run's instructions; one in mid-run is not", () => {
  const out = convert([
    {
      id: "r1",
      messages: [
        { role: "system", content: "Always call read_policy before issue_refund." },
        { role: "user", content: "Refund order 7" },
        { role: "assistant", content: "", tool_calls: [{ id: "c1", function: { name: "issue_refund", arguments: '{"id":"7"}' } }] },
        { role: "tool", tool_call_id: "c1", content: '{"refunded":true}' },
        { role: "system", content: "Reminder: be brief." },
        { role: "assistant", content: "Done." }
      ]
    },
    { id: "r2", messages: [{ role: "user", content: "Hello" }, { role: "assistant", content: "Hi." }, { role: "system", content: "A note added later." }, { role: "assistant", content: "Anything else?" }] }
  ]);
  const rowsOf = (id: string) => out.spans.filter((span) => span.trace_id === id).map((span) => ({ ...span, parent_span_id: span.parent_span_id ?? "" })) as unknown as Record<string, unknown>[];
  const first = buildRun("r1", rowsOf("r1"), []);
  assert.equal(first.instructions, "Always call read_policy before issue_refund.");
  assert.equal(first.instructionsStep, 1);
  assert.equal(first.task, "Refund order 7");
  const second = buildRun("r2", rowsOf("r2"), []);
  assert.equal(second.instructions, undefined);
  assert.equal(second.instructionsStep, undefined);
});

test("a file of lines keeps its good lines when a few are not JSON, and is refused when most are not", () => {
  const raw = '{"trace_id":"t1","span_id":"a","name":"x","kind":"TOOL"}\n{"trace_id":"t2","span_id":"b","na\n{"trace_id":"t3","span_id":"c","name":"z","kind":"TOOL"}\n';
  const { value, badLines } = parseLines(raw);
  assert.deepEqual(badLines, [2]);
  assert.deepEqual(convert(value).runIds, ["t1", "t3"]);
  assert.throws(() => parseInput(raw), /Line 2 is not JSON/);
  assert.throws(() => parseLines("not json\nnor this\n{}"), /Line 1 is not JSON, and neither are 1 of the other 2 lines/);
  assert.throws(() => parseLines('{"runs": [{"id": 1, "messages": ['), /not valid JSON/);
  assert.throws(() => parseLines(""), /^Error: The file is empty\.$/);
  assert.throws(() => parseLines(" \n\n"), /^Error: The file is empty\.$/);
  assert.deepEqual(parseLines('{"spans": []}'), { value: { spans: [] }, badLines: [] });
});

test("a change that was turned down says so in its reply, unless turning down is the tool's job or what it was asked to set", () => {
  assert.equal(resultLooksFailed('{"filing_no":"F-1","status":"rejected","reason":"caption does not match"}', true, "submit_filing", '{"doc":"D-1"}'), true);
  assert.equal(resultLooksFailed('{"status":"declined"}', true, "mcp__bank__charge_card"), true);
  // A lookup describes the thing it looked up.
  assert.equal(resultLooksFailed('{"filing_no":"F-1","status":"rejected"}', false, "filing_status"), false);
  // reject_claim answering "rejected" did its job.
  assert.equal(resultLooksFailed('{"status":"rejected"}', true, "reject_claim"), false);
  assert.equal(resultLooksFailed('{"status":"denied"}', true, "billing.deny_request"), false);
  // close_ticket told to set "declined" repeats it.
  assert.equal(resultLooksFailed('{"ticket":"T-9","status":"declined"}', true, "close_ticket", '{"ticket":"T-9","outcome":"declined"}'), false);
});

test("a list's items that are not runs are counted, and an id that had to be respelled is kept beside the new one", () => {
  const run = (id: string) => ({ id, agent_name: "Clerk", messages: [{ role: "user", content: "file it" }, { role: "assistant", content: "done" }] });
  const converted = convert([run("case/01"), run("case-02"), null, 7, { id: "x", turns_list: [] }]);
  assert.equal(converted.skipped, 3);
  assert.deepEqual(converted.runIds, ["case-01", "case-02"]);
  assert.deepEqual([...converted.given], [["case-01", "case/01"]]);
});

test("steps that carry a step number or a time are put in that order when the list is not", () => {
  const step = (n: number, tool: string) => ({ step: n, tool, output: "{}", timestamp: 1000 + n });
  const shuffled = convert([{ id: "r1", agent: "Clerk", steps: [step(3, "pay_fee"), step(1, "get_matter"), step(2, "quote_fee")] }]);
  assert.deepEqual(shuffled.spans.filter((span) => span.kind === "TOOL").map((span) => span.name), ["get_matter", "quote_fee", "pay_fee"]);
  // The same run written in order is the same run: same content, same ids.
  const sorted = convert([{ id: "r1", agent: "Clerk", steps: [step(1, "get_matter"), step(2, "quote_fee"), step(3, "pay_fee")] }]);
  assert.deepEqual(shuffled.roots, sorted.roots);
  // Times given as dates work the same way; items with no number or time are left as they are.
  const dated = convert([{ id: "r2", agent: "Clerk", steps: [{ tool: "b", created_at: "2026-12-31T10:00:02Z" }, { tool: "a", created_at: "2026-12-31T10:00:01Z" }] }]);
  assert.deepEqual(dated.spans.filter((span) => span.kind === "TOOL").map((span) => span.name), ["a", "b"]);
  const plain = convert([{ id: "r3", agent: "Clerk", steps: [{ tool: "b" }, { tool: "a" }] }]);
  assert.deepEqual(plain.spans.filter((span) => span.kind === "TOOL").map((span) => span.name), ["b", "a"]);
});

test("runs that came as spans are put under the file's project, and keep one their recorder named unless a name is asked for", () => {
  const spans = convert({ spans: [
    { trace_id: "t1", span_id: "a", name: "x", kind: "TOOL" },
    { trace_id: "t2", span_id: "b", name: "x", kind: "TOOL", project_id: "theirs" }
  ] });
  assert.deepEqual(underProject(spans, "ff-file", false).spans.map((span) => span.project_id), ["ff-file", "theirs"]);
  assert.deepEqual(underProject(spans, "mine", true).spans.map((span) => span.project_id), ["mine", "mine"]);

  const otlp = convert({ resourceSpans: [
    { resource: { attributes: [{ key: "service.name", value: { stringValue: "desk" } }] }, scopeSpans: [{ spans: [{ traceId: "aa", spanId: "01", name: "x" }] }] },
    { resource: { attributes: [{ key: "project.id", value: { stringValue: "theirs" } }] }, scopeSpans: [{ spans: [{ traceId: "bb", spanId: "02", name: "x" }] }] }
  ] });
  const projects = (converted: ReturnType<typeof convert>): string[] =>
    (converted.otlp as { resourceSpans: { resource: { attributes: { key: string; value: { stringValue: string } }[] } }[] }[])
      .flatMap((body) => body.resourceSpans.map((entry) => entry.resource.attributes.filter((one) => one.key === "project.id" || one.key === "project_id").map((one) => one.value.stringValue).join("+")));
  assert.deepEqual(projects(underProject(otlp, "ff-file", false)), ["ff-file", "theirs"]);
  assert.deepEqual(projects(underProject(otlp, "mine", true)), ["mine", "mine"]);
  // A list of runs was given its project when it was converted.
  const list = convert([{ id: "r1", messages: [{ role: "user", content: "hi" }, { role: "assistant", content: "hello" }] }], "ff-list");
  assert.equal(underProject(list, "other", true), list);
});

test("a state that says the change was not made marks the step failed, unless the call asked for that state", () => {
  assert.equal(resultLooksFailed('{"message": "branch has no commits", "number": null, "state": "not_created"}', true, "open_pull_request", '{"branch":"fix/1"}'), true);
  assert.equal(resultLooksFailed('{"status": "not sent"}', true, "send_notice", '{"to":"a"}'), true);
  // A lookup that reports the same words is describing the thing it looked up.
  assert.equal(resultLooksFailed('{"state": "not_created"}', false, "get_pull_request", '{"number":4}'), false);
  // set_delivery({"state": "not_delivered"}) answering "not_delivered" did what it was asked.
  assert.equal(resultLooksFailed('{"state": "not_delivered"}', true, "set_delivery", '{"state":"not_delivered"}'), false);
  assert.equal(resultLooksFailed('{"state": "open"}', true, "open_pull_request", "{}"), false);
});

test("a list with a tool's reply before its call is counted as out of order", () => {
  const call = { role: "assistant", content: "", tool_calls: [{ id: "c1", function: { name: "get_job", arguments: "{}" } }] };
  const reply = { role: "tool", tool_call_id: "c1", content: '{"job": 1}' };
  const closing = { role: "assistant", content: "Done." };
  assert.equal(replyBeforeCall([call, reply, closing]), false);
  assert.equal(replyBeforeCall([closing, reply, call]), true);
  // No call ids to go by: nothing can be said.
  assert.equal(replyBeforeCall([{ role: "tool", content: "x" }, { role: "assistant", content: "y" }]), false);
  assert.equal(convert([{ id: "a", messages: [call, reply, closing] }, { id: "b", messages: [reply, closing, call] }]).outOfOrder, 1);
  assert.equal(convert([{ id: "a", messages: [call, reply, closing] }]).outOfOrder, undefined);
  // A list that carries step numbers is put in their order first, so it is not counted however the file lists it.
  const numbered = [{ ...closing, step: 3 }, { ...reply, step: 2 }, { ...call, step: 1 }];
  assert.equal(replyBeforeCall(numbered), true);
  assert.equal(convert([{ id: "n", messages: numbered }]).outOfOrder, undefined);
});

test("tool calls and replies written as blocks inside a message's content are each read as a step", () => {
  const blocks = {
    id: "b1",
    system: "Always call read_policy before issue_refund.",
    messages: [
      { role: "user", content: "Refund order 7" },
      { role: "assistant", content: [{ type: "text", text: "Looking it up." }, { type: "tool_use", id: "t1", name: "read_policy", input: { kind: "refund" } }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: '{"window_days":30}' }] },
      { role: "assistant", content: [{ type: "tool_use", id: "t2", name: "issue_refund", input: { id: "7" } }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "t2", is_error: true, content: [{ type: "text", text: "card declined" }] }] },
      { role: "assistant", content: [{ type: "text", text: "The refund did not go through." }] }
    ]
  };
  const out = convert([blocks]);
  const rows = out.spans.map((span) => ({ ...span, parent_span_id: span.parent_span_id ?? "" })) as unknown as Record<string, unknown>[];
  const read = buildRun("b1", rows, []);
  const tools = read.steps.filter((step) => step.kind === "TOOL");
  assert.deepEqual(tools.map((step) => [step.name, step.status, step.args, step.result || step.error]), [
    ["read_policy", "OK", '{"kind":"refund"}', '{"window_days":30}'],
    ["issue_refund", "ERROR", '{"id":"7"}', "card declined"]
  ]);
  // The instructions kept beside the messages are the run's instructions, and the words of a text block are the message.
  assert.equal(read.instructions, "Always call read_policy before issue_refund.");
  assert.equal(read.task, "Refund order 7");
  assert.equal(read.steps.at(-1)!.text, "The refund did not go through.");
  // Each step keeps the number of the message it was in.
  assert.deepEqual(tools.map((step) => step.recordedIndex), [2, 4]);

  // The same calls written as parts that hold a functionCall and a functionResponse.
  const parts = convert([{
    id: "p1",
    messages: [
      { role: "user", parts: [{ text: "Refund order 7" }] },
      { role: "model", parts: [{ functionCall: { name: "issue_refund", args: { id: "7" } } }] },
      { role: "user", parts: [{ functionResponse: { name: "issue_refund", response: { refunded: true } } }] },
      { role: "model", parts: [{ text: "Done." }] }
    ]
  }]);
  const partRows = parts.spans.map((span) => ({ ...span, parent_span_id: span.parent_span_id ?? "" })) as unknown as Record<string, unknown>[];
  assert.deepEqual(buildRun("p1", partRows, []).steps.filter((step) => step.kind === "TOOL").map((step) => [step.name, step.args, step.result]), [["issue_refund", '{"id":"7"}', '{"refunded":true}']]);
  // A message that holds only text parts keeps its words: what the user asked and what the agent said last.
  const partRun = buildRun("p1", partRows, []);
  assert.equal(partRun.task, "Refund order 7");
  assert.equal(partRun.steps.at(-1)!.text, "Done.");

  // A list with no such content is stored exactly as before: same ids, same steps.
  const plain = [{ id: "r1", messages: [{ role: "user", content: "Hello" }, { role: "assistant", content: "Hi." }] }];
  assert.deepEqual(convert(plain).spans.map((span) => span.step_index), [undefined, 0, 1]);
});
