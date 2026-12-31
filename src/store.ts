import type { Converted } from "./formats.ts";
import { lit, type TrajectDb } from "./trajectdb.ts";

export interface Stored extends Converted {
  /** Runs written under a name of their own because TrajectDB already held their id for a different run. */
  renamed: { from: string; to: string }[];
}

const CHUNK = 200;

/**
 * Write converted runs to TrajectDB and say what they are stored as.
 *
 * Runs that came as spans carry ids made by their recorder and go in as they are. A run that came in
 * a list has whatever id its file gave it, and TrajectDB adds spans to a trace it already holds: a
 * second file that calls another run "1" would get its steps appended to the first run "1". So a
 * run whose id TrajectDB already holds for different content is stored under a name of its own
 * (`1~3fa9c2`), and a run TrajectDB already holds as it is keeps the name it was stored under and is
 * not written a second time.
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
  const spans = converted.spans
    .filter((span) => !there.has(span.trace_id))
    .map((span) => (to.has(span.trace_id) ? { ...span, trace_id: name(span.trace_id) } : span));
  if (spans.length > 0) await db.ingest(spans);
  for (const body of converted.otlp) await db.ingestOtlp(body);
  return {
    ...converted,
    spans,
    runIds: converted.runIds.map(name),
    labels: new Map([...converted.labels].map(([id, label]) => [name(id), label])),
    roots: new Map([...converted.roots].map(([id, root]) => [name(id), root])),
    // A run stored under a name of its own was given another id by its file, too.
    given: new Map([...converted.runIds.filter((id) => converted.given.has(id) || name(id) !== id).map((id): [string, string] => [name(id), converted.given.get(id) ?? id])]),
    renamed: [...to].filter(([from]) => !there.has(from)).map(([from, renamedTo]) => ({ from, to: renamedTo }))
  };
};
