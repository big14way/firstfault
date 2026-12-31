// What Firstfault remembers: the faults an engineer has confirmed with `promote`.
// They live in TrajectDB as scores on the step that was wrong, so the memory is one
// query, it travels with the database, and nothing gets into it without a human yes.
import { faultKey, SCORE_NAME } from "./promote.ts";
import { lit, type TrajectDb } from "./trajectdb.ts";
import type { Run, Signal } from "./types.ts";

export interface ConfirmedPattern {
  agent: string;
  /** The rule, with what it was about after a colon when the rule says more than where. */
  rule: string;
  /** The name of the step that was confirmed as the first wrong one. */
  step: string;
  runIds: string[];
}

const text = (value: unknown): string => (typeof value === "string" ? value : value === null || value === undefined ? "" : String(value));

export const confirmedQuery = (): string =>
  `SELECT s.trace_id AS trace_id, s.value_cat AS rule, p.kind AS kind, p.tool_name AS tool_name, p.name AS name, p.agent_name AS agent_name ` +
  `FROM scores s JOIN spans p ON s.span_id = p.span_id WHERE s.name = ${lit(SCORE_NAME)}`;

/** Every confirmed fault in this database, grouped by agent, rule and step name. Empty when there are none. */
export const loadConfirmed = async (db: TrajectDb): Promise<ConfirmedPattern[]> => {
  let rows: Record<string, unknown>[];
  try {
    rows = (await db.query(confirmedQuery())).rows;
  } catch {
    return [];
  }
  if (rows.length === 0) return [];

  // The agent a run belongs to is named on its root span.
  const traceIds = [...new Set(rows.map((row) => text(row["trace_id"])))];
  const agentOf = new Map<string, string>();
  for (let i = 0; i < traceIds.length; i += 200) {
    const chunk = traceIds.slice(i, i + 200).map(lit).join(", ");
    const roots = await db.query(`SELECT trace_id, agent_name, parent_span_id FROM spans WHERE kind IN ('AGENT', 'CHAIN') AND trace_id IN (${chunk})`);
    for (const root of roots.rows) {
      const id = text(root["trace_id"]);
      if (!agentOf.has(id) || text(root["parent_span_id"]) === "") agentOf.set(id, text(root["agent_name"]));
    }
  }

  const patterns = new Map<string, ConfirmedPattern>();
  for (const row of rows) {
    const traceId = text(row["trace_id"]);
    const kind = text(row["kind"]).toUpperCase();
    const tool = text(row["tool_name"]);
    const step = kind === "TOOL" && tool !== "" ? tool : text(row["name"]) || tool;
    const agent = agentOf.get(traceId) ?? text(row["agent_name"]);
    const rule = text(row["rule"]);
    const key = `${agent}\u0000${rule}\u0000${step}`;
    if (!patterns.has(key)) patterns.set(key, { agent, rule, step, runIds: [] });
    const pattern = patterns.get(key)!;
    if (!pattern.runIds.includes(traceId)) pattern.runIds.push(traceId);
  }
  return [...patterns.values()];
};

/**
 * Mark the signals that match a fault confirmed before on another run of the same agent.
 * A signal the rules were only half sure of becomes a finding once an engineer has
 * confirmed the same thing: same agent, same rule, about the same thing, at the same step.
 * A notice sent twice with the same arguments, once confirmed, says nothing about a run
 * that sent two different notices.
 */
export const applyMemory = (run: Run, signals: Signal[], confirmed: ConfirmedPattern[]): Signal[] =>
  signals.map((signal) => {
    const stepName = run.steps.find((step) => step.position === signal.position)?.name ?? "";
    const match = confirmed.find((pattern) => pattern.agent === run.agent && pattern.rule === faultKey(signal) && pattern.step === stepName);
    const others = match ? match.runIds.filter((id) => id !== run.id) : [];
    if (others.length === 0) return signal;
    return { ...signal, strength: "hard", confirmedBefore: { times: others.length, firstRunId: others[0]! } };
  });
