import type { Run, Step } from "../src/types.ts";

/**
 * Build a run from a compact list: "tool" for an OK call, "tool!" for a failed one,
 * and a leading "+" for a call issued in the same turn as the one before it.
 */
export const run = (id: string, calls: string[], extra: Partial<Run> = {}): Run => {
  let batch = 0;
  const steps: Step[] = calls.map((raw, i) => {
    const parallel = raw.startsWith("+");
    const call = parallel ? raw.slice(1) : raw;
    if (!parallel) batch++;
    const failed = call.endsWith("!");
    const name = failed ? call.slice(0, -1) : call;
    return {
      position: i + 1,
      recordedIndex: i,
      batch,
      spanId: `${id}-${i}`,
      kind: "TOOL",
      name,
      actor: "agent",
      status: failed ? "ERROR" : "OK",
      error: failed ? `${name} timed out` : "",
      args: "",
      result: "",
      text: ""
    };
  });
  return { id, agent: "desk", declared: "unknown", task: "", steps, anomalies: [], rich: false, ...extra };
};
