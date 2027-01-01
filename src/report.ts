import type { Finding } from "./types.ts";

const short = (id: string): string => (id.length > 14 ? `${id.slice(0, 12)}…` : id);

const stepLabel = (finding: Finding): string => {
  const step = finding.firstWrongStep!;
  const recorded = step.recordedIndex !== null && step.recordedIndex !== step.position ? ` (recorded as step ${step.recordedIndex})` : "";
  return `step ${step.position} of ${finding.stepCount}, ${step.name}${recorded}`;
};

/** One run's finding as plain lines for a terminal. */
/** What a mistake led to, in words, as the second check read it. */
export const effectWords = (effect: string | null | undefined): string =>
  effect === "wrong_change" ? "a change was made that should not have been, or with wrong values."
    : effect === "not_done" ? "something the user asked for was never done."
    : effect === "wrong_answer" ? "the user was left with wrong information."
    : effect === "process_only" ? "a required question, check or confirmation was skipped; the changes made were the ones asked for."
    : "";

export const findingLines = (finding: Finding): string[] => {
  const lines: string[] = [];
  lines.push(`${finding.verdict.padEnd(7)} ${finding.runId}  (${finding.sourceId !== undefined ? `given as ${finding.sourceId}, ` : ""}${finding.agent}, ${finding.stepCount} steps)`);
  if (finding.verdict === "CLEAN") return lines;
  lines.push(`  First wrong step: ${finding.firstWrongStep === null ? "not located" : stepLabel(finding)}`);
  lines.push(`  Why: ${finding.cause}`);
  const at = finding.firstWrongStep?.position;
  const byRules = finding.decidedBy === "rules";
  const lead = byRules
    ? finding.signals.find((signal) => signal.position === at && signal.rule !== "declared_failed") ??
      finding.signals.find((signal) => signal.rule !== "declared_failed")
    : undefined;
  for (const item of finding.evidence) lines.push(`  Evidence: step ${item.position} ${item.field}: "${item.quote}"`);
  if (lead) lines.push(`  Check it yourself: ${lead.query}`);
  if (lead?.usualQuery) lines.push(`  The runs of this agent that do take the step: ${lead.usualQuery}`);
  else if (at !== undefined) {
    lines.push(`  Check it yourself: SELECT name, status, output_text, tool_args, tool_result FROM spans WHERE trace_id = '${finding.runId.replaceAll("'", "''")}' AND span_id = '${finding.firstWrongStep!.spanId}'`);
  }
  if (lead?.confirmedBefore) {
    const { times, firstRunId } = lead.confirmedBefore;
    lines.push(`  Seen before: an engineer confirmed this same fault on ${times} earlier ${times === 1 ? "run" : "runs"} of this agent (first: ${firstRunId.slice(0, 12)}…).`);
  }
  if (!byRules) lines.push(`  Read by ${finding.decidedBy}${finding.confidence === null ? "" : `, confidence ${finding.confidence.toFixed(2)}`}; every quote above was found in the step it names.`);
  if (finding.instructionsDiffer && ![finding.cause, ...finding.signals.map((signal) => signal.summary)].some((text) => /given different instructions/.test(text))) lines.push("  This run was given different instructions from the good runs of this agent.");
  if (finding.challenge?.stands === "yes" && finding.challenge.effect === "process_only") {
    lines.push("  A second check agreed the step was a mistake, but only of process: a required question, check or confirmation was skipped, and the changes made were the ones asked for. So it is listed as unsure, not as a failure.");
  } else if (finding.challenge?.stands === "yes") {
    lines.push("  A second check tried to knock this down against the record and could not.");
    const led = effectWords(finding.challenge.effect);
    if (led !== "") lines.push(`  What it led to: ${led}`);
  }
  if (finding.challenge?.stands === "no") {
    lines.push(`  A second check found the record does not support it: ${finding.challenge.reason}`);
    for (const item of finding.challenge.evidence) lines.push(`    step ${item.position}${item.named === undefined ? "" : ` (given as step ${item.named})`}: "${item.quote}"`);
  }
  if (finding.modelError) lines.push("  The model could not be reached for this run, so this rests on the rules alone.");
  if (finding.surfacedAt) lines.push(`  It showed later, at step ${finding.surfacedAt.position}: ${finding.surfacedAt.summary}`);
  const others = finding.signals.filter((signal) => signal !== lead && signal.rule !== "declared_failed" && signal.position !== finding.surfacedAt?.position);
  for (const signal of others) lines.push(`  Also: ${signal.summary}`);
  if (finding.split) {
    const where = finding.split.sameSteps
      ? "the two runs take the same steps in the same order, so the difference is in what the steps were given or returned"
      : finding.split.position === null
      ? "this run does the same steps and then stops early"
      : finding.split.position === 1
        ? "the two runs differ from the first step"
        : `the two runs match up to step ${finding.split.position - 1} and differ at step ${finding.split.position}`;
    lines.push(finding.split.unsure
      ? `  Nearest run with no failed step: ${short(finding.split.goodRunId)}, which is itself marked unsure, as no run found clean could be used (of ${finding.split.poolSize} good runs); ${where}`
      : `  Nearest good run: ${short(finding.split.goodRunId)} (of ${finding.split.poolSize} good runs); ${where}`);
    lines.push(`  Check it yourself: ${finding.split.query}`);
  }
  return lines;
};

export const summaryLine = (findings: Finding[]): string => {
  const count = (verdict: string): number => findings.filter((finding) => finding.verdict === verdict).length;
  return `${findings.length} ${findings.length === 1 ? "run" : "runs"} checked: ${count("FAILED")} failed, ${count("UNSURE")} unsure, ${count("CLEAN")} clean`;
};

const UNSURE_SHOWN = 20;

const thousands = (n: number): string => Math.round(n).toLocaleString("en-US");

/** One line on what the model was asked, so the cost of a check can be worked out. Empty when no model was used. */
export const modelUseLine = (findings: Finding[]): string => {
  const used = findings.filter((finding) => finding.modelUse && finding.modelUse.requests > 0);
  if (used.length === 0) return "";
  const sum = (pick: (use: NonNullable<Finding["modelUse"]>) => number): number => used.reduce((total, finding) => total + pick(finding.modelUse!), 0);
  const read = sum((use) => use.input);
  const cached = sum((use) => use.cached);
  const written = sum((use) => use.output);
  const requests = sum((use) => use.requests);
  const asked = `${thousands(requests)} ${requests === 1 ? "request" : "requests"} for ${used.length} ${used.length === 1 ? "run" : "runs"}`;
  if (read + written === 0) return `Model use: ${asked}. The model did not report token counts.`;
  return `Model use: ${asked}; ${thousands(read)} tokens read${cached > 0 ? ` (${thousands(cached)} of them from cache)` : ""}, ${thousands(written)} written.`;
};

/** What "good run" means in a finding. Said once per report. */
export const GOOD_RUNS_ARE = "A good run, below, is a run of the same agent in which no step was found to have failed. A run with a fault that leaves no mark is counted as one.";

export const terminalReport = (findings: Finding[], showUncertain: boolean): string => {
  const shown = findings.filter((finding) => finding.verdict === "FAILED" || (showUncertain && finding.verdict === "UNSURE"));
  const blocks = shown.map((finding) => findingLines(finding).join("\n"));
  // An unsure run is never dropped from view: one line each, the full finding on request.
  const unsure = showUncertain ? [] : findings.filter((finding) => finding.verdict === "UNSURE");
  const lines = unsure.slice(0, UNSURE_SHOWN).map((finding) => {
    const step = finding.firstWrongStep;
    return `  ${short(finding.runId)}  ${step ? `step ${step.position}, ${step.name}: ` : ""}${finding.cause}`;
  });
  if (unsure.length > UNSURE_SHOWN) lines.push(`  and ${unsure.length - UNSURE_SHOWN} more`);
  const tail = unsure.length === 0 ? [] : [`Unsure, worth a look (--show-uncertain gives the full findings):\n${lines.join("\n")}`];
  // The word is used all through the findings, and it means less than it sounds like.
  const compared = findings.some((finding) => finding.split !== null || finding.signals.some((signal) => /\bgood runs?\b/.test(signal.summary)));
  const legend = compared ? [GOOD_RUNS_ARE] : [];
  return [[summaryLine(findings), ...legend].join("\n"), ...blocks, ...tail].join("\n\n");
};

/** The same findings in a shape a script can score. */
export const jsonReport = (findings: Finding[], meta: Record<string, unknown>): string =>
  JSON.stringify(
    {
      ...meta,
      summary: {
        runs: findings.length,
        failed: findings.filter((finding) => finding.verdict === "FAILED").length,
        unsure: findings.filter((finding) => finding.verdict === "UNSURE").length,
        clean: findings.filter((finding) => finding.verdict === "CLEAN").length
      },
      runs: findings
    },
    null,
    2
  );

/** Rows as a plain table. Long values are cut so a row stays on one line. */
export const table = (columns: string[], rows: Record<string, unknown>[], widest = 64): string => {
  const names = columns.length > 0 ? columns : [...new Set(rows.flatMap((row) => Object.keys(row)))];
  if (names.length === 0) return "(no columns)";
  const cell = (value: unknown): string => {
    const text = (value === null || value === undefined ? "" : typeof value === "string" ? value : JSON.stringify(value)).replace(/\s+/g, " ");
    return text.length > widest ? `${text.slice(0, widest - 1)}…` : text;
  };
  const body = rows.map((row) => names.map((name) => cell(row[name])));
  const widths = names.map((name, i) => Math.max(name.length, ...body.map((line) => line[i]!.length)));
  const line = (cells: string[]): string => cells.map((text, i) => text.padEnd(widths[i]!)).join("  ").trimEnd();
  return [line(names), line(widths.map((width) => "-".repeat(width))), ...body.map(line)].join("\n");
};
