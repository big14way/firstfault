import { loadRuns } from "./runs.ts";
import { errorFreeRunIds, nearestGood, ReferencePool, splitAgainst } from "./reference.ts";
import { failedOnItsOwn, structuralSignals } from "./signals.ts";
import type { TrajectDb } from "./trajectdb.ts";
import type { Finding, Run, Signal, Step, Verdict } from "./types.ts";

export interface CheckOptions {
  /** Also compare with error-free runs of the same agent already in TrajectDB. Default true. */
  useStoredRuns?: boolean;
}

const RULE_ORDER = ["retry_loop", "unrecovered_error", "step_error", "prerequisite_skipped", "no_progress_loop", "declared_failed", "ended_early"];

const stepRef = (step: Step): NonNullable<Finding["firstWrongStep"]> => ({
  position: step.position,
  recordedIndex: step.recordedIndex,
  spanId: step.spanId,
  name: step.name,
  actor: step.actor
});

/** Decide one run from its signals: the earliest hard signal wins, soft ones alone only make it UNSURE. */
export const decide = (run: Run, signals: Signal[]): Pick<Finding, "verdict" | "firstWrongStep" | "cause"> => {
  const hard = signals.filter((signal) => signal.strength === "hard");
  const considered = hard.length > 0 ? hard : signals;
  if (considered.length === 0) return { verdict: "CLEAN", firstWrongStep: null, cause: "" };
  const verdict: Verdict = hard.length > 0 ? "FAILED" : "UNSURE";
  const earliest = Math.min(...considered.map((signal) => signal.position));
  const lead = considered
    .filter((signal) => signal.position === earliest)
    .sort((a, b) => RULE_ORDER.indexOf(a.rule) - RULE_ORDER.indexOf(b.rule))[0]!;
  const step = run.steps.find((candidate) => candidate.position === earliest) ?? run.steps[0]!;
  const silent = run.declared === "succeeded" && verdict === "FAILED" ? " The run still reported success." : "";
  return { verdict, firstWrongStep: stepRef(step), cause: lead.summary + silent };
};

/**
 * Check runs that TrajectDB already holds. Uses only what was recorded; no model.
 * Good runs for comparison come from the same batch and, unless switched off, from
 * error-free runs of the same agent already stored.
 */
export const checkRuns = async (db: TrajectDb, runIds: string[], options: CheckOptions = {}): Promise<Finding[]> => {
  const runs = await loadRuns(db, runIds);
  const inBatch = new Set(runs.map((run) => run.id));

  const pools = new Map<string, ReferencePool>();
  for (const agent of new Set(runs.map((run) => run.agent))) {
    let candidates = runs.filter((run) => run.agent === agent);
    if (options.useStoredRuns !== false) {
      const storedIds = (await errorFreeRunIds(db, agent)).filter((id) => !inBatch.has(id));
      if (storedIds.length > 0) candidates = [...candidates, ...(await loadRuns(db, storedIds))];
    }
    pools.set(agent, new ReferencePool(candidates.filter((run) => run.steps.length > 0 && !failedOnItsOwn(run))));
  }

  const findings: Finding[] = [];
  for (const run of runs) {
    const pool = pools.get(run.agent)!;
    const signals = structuralSignals(run, pool.statsWithout(run.id));
    const decision = decide(run, signals);
    let split: Finding["split"] = null;
    if (decision.verdict !== "CLEAN") {
      const others = pool.runs.filter((good) => good.id !== run.id);
      const good = nearestGood(run, others);
      if (good) split = await splitAgainst(db, run, good, others.length);
    }
    // A run that only says "I failed" gives the rules nothing to place the fault with.
    // Use the point where it leaves the nearest good run, or say plainly that it is not located.
    const onlyDeclared = decision.verdict === "FAILED" && signals.every((signal) => signal.strength !== "hard" || signal.rule === "declared_failed");
    if (onlyDeclared) {
      const at = split?.position ?? null;
      const step = at === null ? undefined : run.steps.find((candidate) => candidate.position === at);
      if (step) {
        decision.firstWrongStep = stepRef(step);
        decision.cause = `The run reported that it failed and no step recorded an error. It first departs from the nearest good run at step ${step.position} (${step.name}).`;
      } else {
        decision.firstWrongStep = null;
        decision.cause = "The run reported that it failed, but no step recorded an error and there is no good run to compare it with. The recorded structure does not show where it went wrong.";
      }
    }
    findings.push({
      runId: run.id,
      agent: run.agent,
      ...decision,
      signals,
      split,
      stepCount: run.steps.length,
      decidedBy: "rules"
    });
  }
  return findings;
};
