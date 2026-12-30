import type { Evidence, Run, Step } from "./types.ts";

/** What the investigator claims about one run, before anything is checked. */
export interface Proposal {
  failed: "yes" | "no" | "unsure";
  /** Position of the first wrong step, counted from 1. */
  firstWrongStep: number | null;
  cause: string;
  evidence: { step: number; quote: string }[];
  confidence: number;
}

export interface Checked {
  /** True when the named step exists and at least one quote from that very step is really there. */
  ok: boolean;
  evidence: Evidence[];
  /** Why the proposal was not accepted, in words that can be sent back to the investigator. */
  problems: string[];
}

const normalise = (value: string): string =>
  value
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, "-")
    .replace(/\u00A0/g, " ")
    .replace(/\\n|\\t/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

const FIELDS: { field: Evidence["field"]; of: (step: Step) => string }[] = [
  { field: "text", of: (step) => step.text },
  { field: "result", of: (step) => step.result },
  { field: "args", of: (step) => step.args },
  { field: "error", of: (step) => step.error },
  { field: "name", of: (step) => step.name }
];

/** The shortest quote that counts as evidence, unless the whole field is shorter. */
export const MIN_QUOTE = 12;

/**
 * Find a quote in a step's recorded fields. Whitespace, letter case and typographic
 * quote marks are ignored; nothing else is. A quote with "..." in it must match as
 * pieces in the same order.
 */
export const locateQuote = (step: Step, quote: string): Evidence["field"] | null => {
  // The investigator reads each step as "arguments: …", "result: …", "error: …". Those labels are
  // ours, not the record's, so a quote that starts with one is matched without it.
  const wanted = normalise(quote)
    .replace(/^(\.\.\.|…)+|(\.\.\.|…)+$/g, "")
    .trim()
    .replace(/^(arguments|result|error)\s*:\s*/, "");
  if (wanted === "") return null;
  const pieces = wanted.split(/\s*(?:\.\.\.|…)\s*/).filter((piece) => piece !== "");
  for (const { field, of } of FIELDS) {
    const recorded = normalise(of(step));
    if (recorded === "") continue;
    if (wanted.length < MIN_QUOTE && recorded.length >= MIN_QUOTE && pieces.length === 1) continue;
    let from = 0;
    let found = true;
    for (const piece of pieces) {
      if (pieces.length > 1 && piece.length < 8) {
        found = false;
        break;
      }
      const at = recorded.indexOf(piece, from);
      if (at === -1) {
        found = false;
        break;
      }
      from = at + piece.length;
    }
    if (found) return field;
  }
  return null;
};

/** Check a proposal against the run as recorded. Quotes that are not there are thrown out. */
export const verifyProposal = (run: Run, proposal: Proposal): Checked => {
  const problems: string[] = [];
  const evidence: Evidence[] = [];
  const byPosition = new Map(run.steps.map((step) => [step.position, step]));

  if (proposal.failed !== "yes") return { ok: false, evidence, problems };
  const target = proposal.firstWrongStep;
  if (target === null || !Number.isInteger(target) || !byPosition.has(target)) {
    problems.push(`first_wrong_step must be a step number between 1 and ${run.steps.length}.`);
    return { ok: false, evidence, problems };
  }
  const wrong = byPosition.get(target)!;
  if (wrong.kind === "CUSTOM" && (wrong.name === "user" || wrong.name === "system")) {
    problems.push(`Step ${target} is a ${wrong.name} message. The first wrong step must be something the agent did.`);
  }

  for (const item of proposal.evidence) {
    const step = byPosition.get(item.step);
    if (!step) {
      problems.push(`Evidence names step ${item.step}, which does not exist.`);
      continue;
    }
    const field = locateQuote(step, item.quote);
    if (field === null) {
      problems.push(`The quote "${item.quote.slice(0, 80)}" is not in step ${item.step} as recorded.`);
      continue;
    }
    evidence.push({ position: item.step, field, quote: item.quote.replace(/\s+/g, " ").trim().slice(0, 300) });
  }
  if (!evidence.some((item) => item.position === target)) {
    problems.push(`No quote from step ${target} itself was found in the record. Quote the wrong step word for word.`);
  }
  return { ok: problems.length === 0, evidence, problems };
};

/** Pull the first JSON object out of a model reply and read it as a proposal. */
export const parseProposal = (reply: string): Proposal | null => {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  let value: unknown;
  try {
    value = JSON.parse(reply.slice(start, end + 1));
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const o = value as Record<string, unknown>;
  const failedRaw = String(o["failed"] ?? "").toLowerCase();
  const failed: Proposal["failed"] = failedRaw === "yes" || failedRaw === "true" ? "yes" : failedRaw === "no" || failedRaw === "false" ? "no" : "unsure";
  const stepRaw = o["first_wrong_step"];
  const firstWrongStep = typeof stepRaw === "number" ? stepRaw : typeof stepRaw === "string" && /^\d+$/.test(stepRaw.trim()) ? Number(stepRaw) : null;
  const evidence: Proposal["evidence"] = [];
  if (Array.isArray(o["evidence"])) {
    for (const item of o["evidence"]) {
      if (typeof item !== "object" || item === null) continue;
      const e = item as Record<string, unknown>;
      const step = typeof e["step"] === "number" ? e["step"] : Number(e["step"]);
      if (Number.isInteger(step) && typeof e["quote"] === "string" && e["quote"].trim() !== "") evidence.push({ step, quote: e["quote"] });
    }
  }
  const confidence = typeof o["confidence"] === "number" ? Math.min(1, Math.max(0, o["confidence"])) : 0;
  return { failed, firstWrongStep, cause: typeof o["cause"] === "string" ? o["cause"].trim() : "", evidence, confidence };
};
