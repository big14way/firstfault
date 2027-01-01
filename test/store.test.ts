import assert from "node:assert/strict";
import { test } from "node:test";
import { convert } from "../src/formats.ts";
import { store } from "../src/store.ts";
import type { TrajectDb } from "../src/trajectdb.ts";
import type { SpanInput } from "../src/types.ts";

const messages = (order: string) => [
  { role: "user", content: `Refund order ${order}` },
  { role: "assistant", content: "", tool_calls: [{ id: "c1", function: { name: "lookup_order", arguments: `{"order":"${order}"}` } }] },
  { role: "tool", tool_call_id: "c1", content: '{"status":"delivered"}' },
  { role: "assistant", content: "Done." }
];

/** Just enough of TrajectDB for the storing step: it keeps what was written and answers the two lookups. */
const fakeDb = () => {
  const held: SpanInput[] = [];
  const listed = (sql: string): string[] => [...sql.slice(sql.indexOf(" IN (")).matchAll(/'([^']*)'/g)].map((match) => match[1]!);
  const db = {
    query: async (sql: string) => {
      const ids = new Set(listed(sql));
      const rows = sql.includes("WHERE trace_id IN")
        ? [...new Set(held.filter((span) => ids.has(span.trace_id)).map((span) => span.trace_id))].map((trace_id) => ({ trace_id }))
        : held.filter((span) => ids.has(span.span_id)).map((span) => ({ trace_id: span.trace_id, span_id: span.span_id }));
      return { columns: [], rows, elapsedMs: 0 };
    },
    ingest: async (spans: SpanInput[]) => {
      held.push(...spans);
      return spans.length;
    },
    ingestOtlp: async () => undefined
  };
  return { db: db as unknown as TrajectDb, held };
};

test("a run in a list gets the same spans wherever it stands in the file", () => {
  const first = convert([{ id: "1", messages: messages("A") }, { id: "2", messages: messages("B") }]);
  const moved = convert([{ id: "2", messages: messages("B") }, { id: "1", messages: messages("A") }]);
  const of = (out: typeof first, id: string) => out.spans.filter((span) => span.trace_id === id);
  assert.deepEqual(of(moved, "1"), of(first, "1"));
  assert.deepEqual(of(moved, "2"), of(first, "2"));
});

test("two runs that a file gives one id are both kept, and a run listed twice is read once", () => {
  const out = convert([{ id: "1", messages: messages("A") }, { id: "1", messages: messages("B") }, { id: "1", messages: messages("A") }]);
  assert.equal(out.runIds.length, 2);
  assert.equal(out.runIds[0], "1");
  assert.match(out.runIds[1]!, /^1~[0-9a-f]{6}$/);
  assert.equal(out.repeated, 1);
  assert.equal(new Set(out.spans.map((span) => span.span_id)).size, out.spans.length);
});

test("a second file that reuses an id for another run does not add its steps to the first run", async () => {
  const { db, held } = fakeDb();
  const day1 = await store(db, convert([{ id: "run-1", messages: messages("A") }], "day1"));
  const day2 = await store(db, convert([{ id: "run-1", messages: messages("B") }], "day2"));
  assert.deepEqual(day1.runIds, ["run-1"]);
  assert.deepEqual(day1.renamed, []);
  assert.match(day2.runIds[0]!, /^run-1~[0-9a-f]{6}$/);
  assert.deepEqual(day2.renamed, [{ from: "run-1", to: day2.runIds[0]! }]);
  assert.equal(held.filter((span) => span.trace_id === "run-1").length, 5);
  assert.equal(held.filter((span) => span.trace_id === day2.runIds[0]).length, 5);
});

test("a run the database already holds is not written again, whatever file it comes back in", async () => {
  const { db, held } = fakeDb();
  await store(db, convert([{ id: "1", messages: messages("A") }, { id: "2", messages: messages("B") }], "first"));
  const before = held.length;
  const again = await store(db, convert([{ id: "2", messages: messages("B") }], "subset"));
  assert.equal(held.length, before);
  assert.deepEqual(again.runIds, ["2"]);
  assert.deepEqual(again.renamed, []);
});

test("a run stored under a name of its own is found under that name the next time", async () => {
  const { db, held } = fakeDb();
  await store(db, convert([{ id: "1", messages: messages("A") }], "day1"));
  const second = await store(db, convert([{ id: "1", messages: messages("B") }], "day2"));
  const before = held.length;
  const third = await store(db, convert([{ id: "1", messages: messages("B") }], "day2"));
  assert.deepEqual(third.runIds, second.runIds);
  assert.deepEqual(third.renamed, []);
  assert.equal(held.length, before);
});

test("spans that carry their own ids are written as they are", async () => {
  const { db, held } = fakeDb();
  const spans = [{ trace_id: "t1", span_id: "a", name: "run", kind: "AGENT" }, { trace_id: "t1", span_id: "b", parent_span_id: "a", name: "lookup", kind: "TOOL" }];
  const out = await store(db, convert({ spans }));
  assert.deepEqual(held, spans);
  assert.deepEqual(out.runIds, ["t1"]);
  assert.deepEqual(out.renamed, []);
});

test("steps TrajectDB already holds under the same trace and span id are not written a second time", async () => {
  type Sent = { resourceSpans: { scopeSpans: { spans: { traceId: string; spanId: string }[] }[] }[] };
  const written: { traceId: string; spanId: string }[] = [];
  const bodies: Sent[] = [];
  const db = {
    query: async (sql: string) => {
      const ids = new Set([...sql.slice(sql.indexOf(" IN (")).matchAll(/'([^']*)'/g)].map((match) => match[1]!));
      return { columns: [], rows: written.filter((span) => ids.has(span.traceId)).map((span) => ({ trace_id: span.traceId, span_id: span.spanId })), elapsedMs: 0 };
    },
    ingest: async () => 0,
    ingestOtlp: async (body: Sent) => {
      bodies.push(body);
      for (const resource of body.resourceSpans) for (const scope of resource.scopeSpans) written.push(...scope.spans.map(({ traceId, spanId }) => ({ traceId, spanId })));
    }
  } as unknown as TrajectDb;
  const trace = "0af7651916cd43dd8448eb211c80319c";
  const span = (spanId: string, detail: boolean) => ({
    traceId: trace,
    spanId,
    name: "execute_tool read_gauge",
    kind: 1,
    startTimeUnixNano: `17980000${spanId.slice(-2)}000000000`,
    endTimeUnixNano: `17980000${spanId.slice(-2)}500000000`,
    attributes: [
      { key: "gen_ai.agent.name", value: { stringValue: "Bench" } },
      { key: "gen_ai.tool.name", value: { stringValue: "read_gauge" } },
      ...(detail ? [{ key: "gen_ai.tool.call.result", value: { stringValue: '{"bar": 2}' } }] : [])
    ],
    status: { code: 1 }
  });
  const body = (spans: unknown[]) => ({ resourceSpans: [{ resource: { attributes: [] }, scopeSpans: [{ scope: {}, spans }] }] });

  const first = await store(db, convert(body([span("b7ad6b7169203301", true), span("b7ad6b7169203302", true)])));
  assert.equal(first.heldAlready, 0);
  assert.equal(written.length, 2);

  // The same two steps exported again with less detail: nothing is sent.
  const thin = await store(db, convert(body([span("b7ad6b7169203301", false), span("b7ad6b7169203302", false)])));
  assert.equal(thin.heldAlready, 1);
  assert.deepEqual(thin.runIds, [trace]);
  assert.equal(bodies.length, 1);

  // The run went on: only the step TrajectDB does not hold is sent.
  const more = await store(db, convert(body([span("b7ad6b7169203302", true), span("b7ad6b7169203303", true)])));
  assert.equal(more.heldAlready, 1);
  assert.deepEqual(bodies[1]!.resourceSpans[0]!.scopeSpans[0]!.spans.map((one) => one.spanId), ["b7ad6b7169203303"]);
  assert.equal(written.length, 3);
});
