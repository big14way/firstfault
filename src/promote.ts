// Turning findings into regression cases. This is the only place Firstfault writes
// anything about a run into TrajectDB, and it does so only after the engineer says yes.
import { createInterface } from "node:readline/promises";
import { lit, type TrajectDb } from "./trajectdb.ts";
import type { Finding, Signal } from "./types.ts";

export const SCORE_NAME = "firstfault.first_wrong_step";

export interface PromotePlan {
  dataset: string;
  scores: Record<string, unknown>[];
  statement: string;
  runIds: string[];
}

/** How a confirmed fault is named in TrajectDB, so the same fault can be recognised on a later run. */
export const faultKey = (signal: Pick<Signal, "rule" | "about"> | undefined): string =>
  signal === undefined ? "rules" : signal.about ? `${signal.rule}:${signal.about}` : signal.rule;

/** What would be written for these findings. Nothing is sent here. */
export const planPromotion = (findings: Finding[], dataset: string): PromotePlan => {
  const confirmed = findings.filter((finding) => finding.verdict === "FAILED" && finding.firstWrongStep !== null);
  const scores = confirmed.map((finding) => ({
    // The same id on every promote, so promoting twice updates the score instead of adding another.
    idempotency_key: `firstfault:${finding.runId}`,
    trace_id: finding.runId,
    span_id: finding.firstWrongStep!.spanId,
    name: SCORE_NAME,
    value_num: finding.firstWrongStep!.position,
    value_bool: false,
    // The rule, and after a colon what it was about: "prerequisite_skipped:without check_consent".
    // A finding the reader made is filed under the rule that was half sure of the same step, when one was.
    value_cat: ((at) => (finding.decidedBy === "rules" || at !== undefined ? faultKey(at) : "content"))(finding.signals.find((signal) => signal.position === finding.firstWrongStep!.position)),
    source: "HUMAN",
    evaluator_version: "firstfault-0.1",
    rationale: finding.cause
  }));
  const runIds = confirmed.map((finding) => finding.runId);
  const statement = `PROMOTE TO DATASET ${lit(dataset)} FROM TRACES WHERE trace_id IN (${runIds.map(lit).join(", ")})`;
  return { dataset, scores, statement, runIds };
};

export const describePlan = (plan: PromotePlan, findings: Finding[], url: string): string => {
  const lines = [`This will write to TrajectDB at ${url}:`, ""];
  for (const score of plan.scores) {
    const finding = findings.find((candidate) => candidate.runId === score["trace_id"])!;
    lines.push(`  ${finding.runId}: step ${finding.firstWrongStep!.position} (${finding.firstWrongStep!.name}) marked as the first wrong step`);
    lines.push(`    ${finding.cause}`);
  }
  lines.push("", `  ${plan.scores.length} scores named ${SCORE_NAME}`, `  ${plan.statement}`);
  return lines.join("\n");
};

export const askYes = async (question: string): Promise<boolean> => {
  if (!process.stdin.isTTY) return false;
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await prompt.question(`${question} [y/N] `);
  prompt.close();
  return /^y(es)?$/i.test(answer.trim());
};

/** Write the plan. Call only after the engineer has agreed to it. */
export const applyPromotion = async (db: TrajectDb, plan: PromotePlan): Promise<{ version: unknown; items: unknown }> => {
  await db.putScores(plan.scores);
  const result = await db.query(plan.statement);
  const row = result.rows[0] ?? {};
  return { version: row["version"] ?? null, items: row["item_count"] ?? row["items"] ?? null };
};
