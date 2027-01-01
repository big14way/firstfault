import type { Converted } from "./formats.ts";
import { lit, type TrajectDb } from "./trajectdb.ts";

export interface Stored extends Converted {
  /** Runs written under a name of their own because TrajectDB already held their id for a different run. */
  renamed: { from: string; to: string }[];
  /** Runs that came as spans with steps TrajectDB already held under the same trace and span id. Those steps were not written again. */
  heldAlready: number;
}

const CHUNK = 200;

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const pair = (trace: unknown, span: unknown): string => `${String(trace).toLowerCase()}/${String(span).toLowerCase()}`;

/** The trace and span ids TrajectDB holds for these runs. */
const heldSpans = async (db: TrajectDb, traceIds: string[]): Promise<Set<string>> => {
  const held = new Set<string>();
  for (let i = 0; i < traceIds.length; i += 50) {
    const chunk = traceIds.slice(i, i + 50);
    const rows = await db.query(`SELECT DISTINCT trace_id, span_id FROM spans WHERE trace_id IN (${chunk.map((id) => lit(id)).join(", ")})`);
    for (const row of rows.rows) held.add(pair(row["trace_id"], row["span_id"]));
  }
  return held;
};

/** An OpenTelemetry body without the spans TrajectDB already holds, or null when none are left. */
const withoutHeld = (body: unknown, held: Set<string>, again: Set<string>): unknown | null => {
  if (!isObject(body) || !Array.isArray(body["resourceSpans"])) return body;
  let left = 0;
  const resourceSpans = (body["resourceSpans"] as unknown[]).map((resource) => {
    if (!isObject(resource) || !Array.isArray(resource["scopeSpans"])) return resource;
    return {
      ...resource,
      scopeSpans: (resource["scopeSpans"] as unknown[]).map((scope) => {
        if (!isObject(scope) || !Array.isArray(scope["spans"])) return scope;
        const spans = (scope["spans"] as unknown[]).filter((span) => {
          if (!isObject(span) || !held.has(pair(span["traceId"], span["spanId"]))) return true;
          again.add(String(span["traceId"]).toLowerCase());
          return false;
        });
        left += spans.length;
        return { ...scope, spans };
      })
    };
  });
  return left === 0 ? null : { ...body, resourceSpans };
};

/**
 * Write converted runs to TrajectDB and say what they are stored as.
 *
 * Runs that came as spans carry ids made by their recorder and go in as they are. A run that came in
 * a list has whatever id its file gave it, and TrajectDB adds spans to a trace it already holds: a
 * second file that calls another run "1" would get its steps appended to the first run "1". So a
 * run whose id TrajectDB already holds for different content is stored under a name of its own
 * (`1~3fa9c2`), and a run TrajectDB already holds as it is keeps the name it was stored under and is
 * not written a second time.
 *
 * TrajectDB also adds a span to a trace when it holds one with the same span id and other content:
 * the same traces exported a second time with less detail would give every run each step twice. A
 * span whose trace and span id TrajectDB holds is the same step recorded again, and is left out.
 */
export const store = async (db: TrajectDb, converted: Converted): Promise<Stored> => {
  const to = new Map<string, string>();
  const there = new Set<string>();
  if (converted.roots.size > 0) {
    const entries = [...converted.roots];
    const held = new Set<string>();
    const storedAs = new Map<string, string>();
    for (let i = 0; i < entries.length; i += CHUNK) {
      const chunk = entries.slice(i, i + CHUNK);
      const byId = await db.query(`SELECT DISTINCT trace_id FROM spans WHERE trace_id IN (${chunk.map(([id]) => lit(id)).join(", ")})`);
      for (const row of byId.rows) held.add(String(row["trace_id"] ?? ""));
      const byRoot = await db.query(`SELECT DISTINCT trace_id, span_id FROM spans WHERE span_id IN (${chunk.map(([, root]) => lit(root)).join(", ")})`);
      for (const row of byRoot.rows) storedAs.set(String(row["span_id"] ?? ""), String(row["trace_id"] ?? ""));
    }
    for (const [id, root] of entries) {
      const already = storedAs.get(root);
      if (already !== undefined) {
        // The root's id is made from the run's content, so this very run is stored. Writing it again
        // from a file with another name would add every step a second time.
        there.add(id);
        if (already !== id) to.set(id, already);
      } else if (held.has(id)) {
        to.set(id, `${id}~${root.slice(0, 6)}`);
      }
    }
  }
  const name = (id: string): string => to.get(id) ?? id;
  // Runs from a list are settled above by their root. Spans carry their recorder's ids.
  const held = converted.roots.size === 0 && converted.runIds.length > 0 ? await heldSpans(db, converted.runIds) : new Set<string>();
  const again = new Set<string>();
  const spans = converted.spans
    .filter((span) => !there.has(span.trace_id))
    .filter((span) => {
      if (!held.has(pair(span.trace_id, span.span_id))) return true;
      again.add(span.trace_id.toLowerCase());
      return false;
    })
    .map((span) => (to.has(span.trace_id) ? { ...span, trace_id: name(span.trace_id) } : span));
  if (spans.length > 0) await db.ingest(spans);
  for (const body of converted.otlp) {
    const rest = held.size === 0 ? body : withoutHeld(body, held, again);
    if (rest !== null) await db.ingestOtlp(rest);
  }
  return {
    ...converted,
    spans,
    heldAlready: again.size,
    runIds: converted.runIds.map(name),
    labels: new Map([...converted.labels].map(([id, label]) => [name(id), label])),
    roots: new Map([...converted.roots].map(([id, root]) => [name(id), root])),
    // A run stored under a name of its own was given another id by its file, too.
    given: new Map([...converted.runIds.filter((id) => converted.given.has(id) || name(id) !== id).map((id): [string, string] => [name(id), converted.given.get(id) ?? id])]),
    renamed: [...to].filter(([from]) => !there.has(from)).map(([from, renamedTo]) => ({ from, to: renamedTo }))
  };
};
