import type { ModelProvider } from "@future-agi/omega-core";
import { challenge, investigate } from "./investigate.ts";
import { pacedFromEnv } from "./pace.ts";
import { applyMemory, loadConfirmed } from "./memory.ts";
import { loadRuns } from "./runs.ts";
import { errorFreeRunIds, nearestGood, ReferencePool, splitAgainst } from "./reference.ts";
import { saysNotDone, changesSomething, failedOnItsOwn, isAction, MIN_POOL_HARD, readingOpens, saidOtherwise, sameArgs, shownAs, structuralSignals } from "./signals.ts";
import type { TrajectDb } from "./trajectdb.ts";
import type { Finding, Run, Signal, Step, Verdict } from "./types.ts";

export interface CheckOptions {
  /**
   * Also compare with error-free runs of the same agent already in TrajectDB. true: always.
   * false: never. Left out: only for an agent with too few runs in the batch to compare among
   * themselves, so that checking a file gives the same answer whatever else the database holds.
   */
  useStoredRuns?: boolean;
  /** Told once per agent where its good runs for comparison came from. */
  onPool?: (agent: string, from: { batch: number; stored: number }) => void;
  /** Told once per agent which of its steps are read as changing something, by name. */
  onChanges?: (agent: string, names: string[]) => void;
  /** Told once, with the steps whose names suggest a change and which the runs showed to be lookups. */
  onShownLookups?: (names: string[]) => void;
  /** Steps read against their names because the runs' instructions, or the tools' own descriptions, say what they do. */
  onSaidOtherwise?: (lookups: string[], changes: string[]) => void;
  /** Told for an agent with several runs in which no tool call was read at all, with the number of its runs. */
  onNoCalls?: (agent: string, runs: number) => void;
  /** Told once, with how many runs are a copy of another run that was checked or compared with. */
  onCopies?: (count: number) => void;
  /** Use the faults confirmed earlier with promote. Default true. */
  useMemory?: boolean;
  /** A vendor:model string. When set, runs that recorded content are also read by the investigator. */
  model?: string;
  /** Have the investigator read only these runs. The rest of the batch gets the rules alone and still serves as good runs. */
  readOnly?: string[];
  /** Every run in the batch is already known to have failed; only the place is in question. */
  allFailed?: boolean;
  /** The investigator's confidence needed before a run the rules passed is called FAILED. Default 0.7. */
  minConfidence?: number;
  /** Have a second agent test each finding that rests on the investigator alone. Default true. */
  challenge?: boolean;
  /** Build the model provider yourself. Tests use this to run on a scripted model with no key. */
  providerFromModel?: (model: string) => ModelProvider;
  budgetChars?: number;
  onProgress?: (note: string) => void;
}

const RULE_ORDER = ["retry_loop", "unrecovered_error", "step_error", "prerequisite_skipped", "ruled_out_step", "reply_about_another", "unsourced_value", "unsourced_answer", "unusual_reply", "repeated_action", "no_progress_loop", "declared_failed", "follow_up_missing", "ended_early", "no_last_word"];

const stepRef = (step: Step): NonNullable<Finding["firstWrongStep"]> => ({
  position: step.position,
  recordedIndex: step.recordedIndex,
  spanId: step.spanId,
  name: step.name,
  actor: step.actor
});

/**
 * Whether a finding that rests on the reader alone is still called a failure after the second check.
 * It is not when the second check knocked it down, nor when the mistake is one of process alone: a
 * question or a check left out, while what was changed and what the user was told are as asked.
 * Such a run is listed as unsure. Chosen on the tau-bench airline tuning runs.
 */
export const heldUp = (second: { stands: "yes" | "no"; effect: string | null }): boolean =>
  second.stands === "yes" && second.effect !== "process_only";

/**
 * Whether an agent's good runs should be topped up from the ones stored earlier.
 * Asked for or refused: as told. Otherwise only when the batch has too few of its own.
 */
export const wantsStored = (asked: boolean | undefined, goodInBatch: number): boolean => asked ?? goodInBatch < MIN_POOL_HARD;

/** Decide one run from its signals: the earliest hard signal wins, soft ones alone only make it UNSURE. */
export const decide = (run: Run, signals: Signal[]): Pick<Finding, "verdict" | "firstWrongStep" | "cause"> => {
  const hard = signals.filter((signal) => signal.strength === "hard");
  const considered = hard.length > 0 ? hard : signals;
  // A run with no steps gives nothing to check. Calling it clean would say more than is known.
  if (run.steps.length === 0) {
    return run.declared === "failed"
      ? { verdict: "FAILED", firstWrongStep: null, cause: "The run reported that it failed and recorded no steps, so there is no step to point at." }
      : { verdict: "UNSURE", firstWrongStep: null, cause: "Nothing was recorded for this run: it has no steps, so there is nothing to check. The agent may never have started, or the recording may have been lost." };
  }
  if (considered.length === 0) return { verdict: "CLEAN", firstWrongStep: null, cause: "" };
  const verdict: Verdict = hard.length > 0 ? "FAILED" : "UNSURE";
  const earliest = Math.min(...considered.map((signal) => signal.position));
  const lead = considered
    .filter((signal) => signal.position === earliest)
    .sort((a, b) => RULE_ORDER.indexOf(a.rule) - RULE_ORDER.indexOf(b.rule))[0]!;
  const step = run.steps.find((candidate) => candidate.position === earliest) ?? run.steps[0]!;
  // Recorded as a success, and the agent's last message does not say otherwise.
  const silent = run.declared === "succeeded" && verdict === "FAILED" && !saysNotDone(run) ? " The run still reported success." : "";
  return { verdict, firstWrongStep: stepRef(step), cause: lead.summary + silent };
};

/**
 * The run a finding is set against: the nearest of the runs this check calls clean. A run it marks
 * unsure is used only when no clean one can be, and the finding then says so. A run it calls
 * failed is never used.
 */
export const comparison = (run: Run, others: Run[], clean: (id: string) => boolean, failed: (id: string) => boolean = () => false): { good: Run; unsure: boolean } | null => {
  const usable = others.filter((good) => !failed(good.id));
  const fromClean = nearestGood(run, usable.filter((good) => clean(good.id)));
  const good = fromClean ?? nearestGood(run, usable);
  return good ? { good, unsure: fromClean === null } : null;
};

/** For a run that only says "I failed": the point where it leaves the nearest good run, or a plain statement that it is not located. */
const fromDeparture = (run: Run, split: Finding["split"]): Pick<Finding, "firstWrongStep" | "cause"> => {
  const at = split?.position ?? null;
  const step = at === null ? undefined : run.steps.find((candidate) => candidate.position === at);
  return step
    ? { firstWrongStep: stepRef(step), cause: `The run reported that it failed and no step recorded an error. It first departs from the nearest good run at step ${step.position} (${step.name}).` }
    : { firstWrongStep: null, cause: "The run reported that it failed, but no step recorded an error and there is no good run to compare it with. The recorded structure does not show where it went wrong." };
};

/**
 * What a run did, call for call, whatever id it has and whatever shape it was recorded in: each
 * tool call with its arguments, its reply and how it ended. Empty when the recording kept no
 * arguments and replies, since runs with the same step names are then not known to be the same run.
 */
const contentKey = (run: Run): string => {
  const actions = run.steps.filter(isAction);
  if (!actions.some((step) => step.args !== "" && step.result !== "")) return "";
  return `${run.agent}\u0000${actions.map((step) => `${step.name}|${step.status}|${sameArgs(step.args)}|${sameArgs(step.result)}`).join("\u0001")}`;
};

/** The runs in a list that are a copy of an earlier one, by id, each with the id of the run it copies. */
export const copiesAmong = (runs: Run[], firstWith: Map<string, string> = new Map()): Map<string, string> => {
  const copies = new Map<string, string>();
  for (const run of runs) {
    const key = contentKey(run);
    if (key === "") continue;
    const first = firstWith.get(key);
    if (first === undefined) firstWith.set(key, run.id);
    else copies.set(run.id, first);
  }
  return copies;
};

/**
 * Check runs that TrajectDB already holds. Uses only what was recorded; no model.
 * Good runs for comparison come from the same batch and, unless switched off, from
 * error-free runs of the same agent already stored.
 */
export const checkRuns = async (db: TrajectDb, runIds: string[], options: CheckOptions = {}): Promise<Finding[]> => {
  // What an earlier check's runs showed about a name does not hold for this one. What this one's
  // show stays in place afterwards, so that a report written from the same runs reads them the same way.
  shownAs([]);
  let runs = await loadRuns(db, runIds);
  // A step named for opening a ticket that is given a ticket the run already had reads it. Whether
  // a reply says its step failed depends on what the step does, so the runs are read again.
  const shown = readingOpens(runs);
  // What the runs' own instructions, or the tools' descriptions, say a step does comes before its name.
  const said = saidOtherwise(runs);
  if (shown.length > 0 || said.lookups.length > 0 || said.changes.length > 0) {
    shownAs([...shown, ...said.lookups], said.changes);
    runs = await loadRuns(db, runIds);
    if (shown.length > 0) options.onShownLookups?.(shown);
    if (said.lookups.length > 0 || said.changes.length > 0) options.onSaidOtherwise?.(said.lookups, said.changes.map(([name]) => name));
  }
  const inBatch = new Set(runs.map((run) => run.id));

  // Faults an engineer confirmed earlier with `promote`, read back from TrajectDB.
  const confirmed = options.useMemory === false ? [] : await loadConfirmed(db);
  const confirmedFailed = new Set(confirmed.flatMap((pattern) => pattern.runIds));
  // A run with recorded errors, or one an engineer confirmed as failed, is never a reference.
  const usable = (run: Run): boolean => run.steps.length > 0 && !failedOnItsOwn(run) && !confirmedFailed.has(run.id);

  // The same run under two ids, as when one export is loaded in two shapes, is one run: a copy is
  // no good run for its original to be compared with, or a fault the two share would hide itself.
  const standsFor = new Map<string, string>();
  const firstWith = new Map<string, string>();
  const pools = new Map<string, ReferencePool>();
  for (const agent of new Set(runs.map((run) => run.agent))) {
    let errorFree = runs.filter((run) => run.agent === agent && usable(run));
    const fromBatch = errorFree.length;
    // Stored runs are the only comparison a small batch has. A batch that can be compared among
    // itself is, unless asked: stored runs that failed quietly would change what it finds.
    if (wantsStored(options.useStoredRuns, fromBatch)) {
      const storedIds = (await errorFreeRunIds(db, agent)).filter((id) => !inBatch.has(id) && !confirmedFailed.has(id));
      if (storedIds.length > 0) errorFree = [...errorFree, ...(await loadRuns(db, storedIds)).filter(usable)];
    }
    for (const [copy, first] of copiesAmong(errorFree, firstWith)) standsFor.set(copy, first);
    errorFree = errorFree.filter((run) => !standsFor.has(run.id));
    let pool = new ReferencePool(errorFree);
    // A run the rules already call failed cannot be a reference for the others.
    // Check the pool once against itself, drop those runs, and build it again.
    const kept = errorFree.filter((run) => decide(run, structuralSignals(run, pool.statsWithout(run.id))).verdict !== "FAILED");
    if (kept.length !== errorFree.length) pool = new ReferencePool(kept);
    // Counted after that, so a run this check calls failed is not reported as one of its own good runs.
    const keptFromBatch = kept.filter((run) => inBatch.has(run.id)).length;
    options.onPool?.(agent, { batch: keptFromBatch, stored: kept.length - keptFromBatch });
    options.onChanges?.(agent, [...new Set(runs.filter((run) => run.agent === agent).flatMap((run) => run.steps.filter(isAction).map((step) => step.name)))].filter(changesSomething).sort());
    const own = runs.filter((run) => run.agent === agent);
    if (own.length > 1 && own.every((run) => run.steps.length > 0 && !run.steps.some(isAction))) options.onNoCalls?.(agent, own.length);
    pools.set(agent, pool);
  }

  // Which runs of a pool the rules call clean. Worked out once per agent, and only when a run needs a comparison.
  const cleanOf = new Map<string, Set<string>>();
  const cleanIn = (agent: string, pool: ReferencePool): Set<string> => {
    let clean = cleanOf.get(agent);
    if (!clean) {
      clean = new Set(pool.runs.filter((good) => decide(good, structuralSignals(good, pool.statsWithout(good.id))).verdict === "CLEAN").map((good) => good.id));
      cleanOf.set(agent, clean);
    }
    return clean;
  };

  if (standsFor.size > 0) options.onCopies?.(standsFor.size);

  const findings: Finding[] = [];
  const placedByDeparture = new Set<string>();
  for (const run of runs) {
    const pool = pools.get(run.agent)!;
    const stats = pool.statsWithout(standsFor.get(run.id) ?? run.id);
    const signals = applyMemory(run, structuralSignals(run, stats), confirmed);
    // Different instructions are never a finding by themselves. The reader is shown both sets, since
    // a run can do exactly what it was told and still be wrong when what it was told had changed.
    const squash = (text: string): string => text.replace(/\s+/g, " ").trim();
    const usualInstructions = stats.instructions !== undefined && run.instructions && squash(stats.instructions) !== squash(run.instructions) ? stats.instructions : undefined;
    const decision = decide(run, signals);
    let split: Finding["split"] = null;
    if (decision.verdict !== "CLEAN") {
      const others = pool.runs.filter((good) => good.id !== run.id && good.id !== standsFor.get(run.id));
      // A run this check marks unsure is a poorer thing to set a run against than one it calls clean,
      // so the clean ones are tried first and the finding says so when none of them could be used.
      const clean = cleanIn(run.agent, pool);
      const against = comparison(run, others, (id) => clean.has(id));
      if (against) split = await splitAgainst(db, run, against.good, others.length, against.unsure);
    }
    // A run that only says "I failed" gives the rules nothing to place the fault with.
    // Use the point where it leaves the nearest good run, or say plainly that it is not located.
    const onlyDeclared = decision.verdict === "FAILED" && signals.every((signal) => signal.strength !== "hard" || signal.rule === "declared_failed");
    if (onlyDeclared) {
      Object.assign(decision, fromDeparture(run, split));
      placedByDeparture.add(run.id);
    }
    const lead = signals.find((signal) => signal.position === decision.firstWrongStep?.position && signal.rule !== "declared_failed");
    const finding: Finding = {
      runId: run.id,
      agent: run.agent,
      ...decision,
      signals,
      split,
      stepCount: run.steps.length,
      decidedBy: "rules",
      evidence: lead?.evidence ?? [],
      surfacedAt: null,
      confidence: null,
      ...(usualInstructions !== undefined ? { instructionsDiffer: true as const } : {})
    };

    // Content: only when the run recorded some and a model was given.
    if (options.model && run.rich && (options.readOnly === undefined || options.readOnly.includes(run.id))) {
      options.onProgress?.(`reading ${run.id} (${run.steps.length} steps)`);
      const providerFromModel = options.providerFromModel ?? pacedFromEnv();
      const knownFailed = options.allFailed === true || decision.verdict === "FAILED";
      const found = await investigate(run, {
        model: options.model,
        knownFailed,
        mustLocate: false,
        budgetChars: options.budgetChars ?? 200_000,
        signals,
        split,
        ...(usualInstructions !== undefined ? { usualInstructions } : {}),
        onRetry: (note) => options.onProgress?.(`${run.id}: ${note}`),
        ...(providerFromModel ? { providerFromModel } : {})
      });
      finding.modelUse = { requests: found.attempts, ...found.tokens };
      const proposal = found.proposal;
      const at = proposal?.firstWrongStep ?? null;
      const step = at === null ? undefined : run.steps.find((candidate) => candidate.position === at);
      const sure = proposal !== null && proposal.failed === "yes" && found.verified && step !== undefined;
      const confident = sure && proposal.confidence >= (options.minConfidence ?? 0.7);
      if (found.error !== "") {
        finding.modelError = found.error;
        options.onProgress?.(`${run.id}: the model could not be asked (${found.error.replace(/\s+/g, " ").slice(0, 100)}); the rules' answer stands`);
      }

      if (decision.verdict === "FAILED" && decision.firstWrongStep !== null) {
        // The rules found where it showed. Accept an earlier cause only with checked quotes.
        if (confident && step.position < decision.firstWrongStep.position) {
          finding.surfacedAt = { position: decision.firstWrongStep.position, summary: decision.cause };
          finding.firstWrongStep = stepRef(step);
          finding.cause = proposal.cause;
          finding.evidence = found.evidence;
          finding.decidedBy = found.model;
          finding.confidence = proposal.confidence;
        }
      } else if (sure && (confident || knownFailed)) {
        finding.verdict = "FAILED";
        finding.firstWrongStep = stepRef(step);
        finding.cause = proposal.cause;
        finding.evidence = found.evidence;
        finding.decidedBy = found.model;
        finding.confidence = proposal.confidence;
        // Nothing but the investigator says this run failed, so a second agent tries to knock the
        // finding down first. It can only do that with a quote that is really in the record.
        if (!knownFailed && options.challenge !== false) {
          const second = await challenge(run, proposal, {
            model: options.model,
            knownFailed,
            mustLocate: false,
            budgetChars: options.budgetChars ?? 200_000,
            signals,
            split,
            ...(usualInstructions !== undefined ? { usualInstructions } : {}),
            onRetry: (note) => options.onProgress?.(`${run.id}: ${note}`),
            ...(providerFromModel ? { providerFromModel } : {})
          });
          finding.modelUse = {
            requests: found.attempts + second.attempts,
            input: found.tokens.input + second.tokens.input,
            output: found.tokens.output + second.tokens.output,
            cached: found.tokens.cached + second.tokens.cached
          };
          if (second.error !== "") finding.modelError = second.error;
          else {
            finding.challenge = { stands: second.stands, effect: second.effect, reason: second.reason, evidence: second.evidence };
            if (!heldUp(second)) finding.verdict = "UNSURE";
          }
        }
      } else if (proposal !== null && proposal.failed === "yes" && finding.verdict === "CLEAN") {
        // It suspects a failure but could not back it with a quote that checks out, or is not confident.
        finding.verdict = "UNSURE";
        finding.firstWrongStep = step ? stepRef(step) : null;
        finding.cause = found.verified
          ? `${proposal.cause} (the investigator's confidence is ${proposal.confidence.toFixed(2)}, below the bar for calling it)`
          : `The investigator suspected step ${at ?? "?"}, but its quote was not found in the record, so the claim is not made.`;
        finding.evidence = found.evidence;
        finding.decidedBy = found.model;
        finding.confidence = proposal.confidence;
      }
    }
    findings.push(finding);
  }

  // A reader can mark a run the rules called clean, and it does so after earlier findings were set
  // against that run. Those findings are set again, against a run the finished check still calls clean.
  if (options.model) {
    const last = new Map(findings.map((finding) => [finding.runId, finding.verdict]));
    const marked = (id: string): boolean => (last.get(id) ?? "CLEAN") !== "CLEAN";
    for (const finding of findings) {
      if (!finding.split || !marked(finding.split.goodRunId)) continue;
      const run = runs.find((candidate) => candidate.id === finding.runId)!;
      const pool = pools.get(run.agent)!;
      const others = pool.runs.filter((good) => good.id !== run.id && good.id !== standsFor.get(run.id));
      const clean = cleanIn(run.agent, pool);
      const against = comparison(run, others, (id) => clean.has(id) && !marked(id), (id) => last.get(id) === "FAILED");
      finding.split = against ? await splitAgainst(db, run, against.good, others.length, against.unsure) : null;
      if (placedByDeparture.has(run.id) && finding.decidedBy === "rules") Object.assign(finding, fromDeparture(run, finding.split));
    }
  }
  return findings;
};
