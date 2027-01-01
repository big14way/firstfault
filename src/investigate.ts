import { runAgent, tool, type ModelProvider } from "@future-agi/omega-core";
import type { Evidence, Run, Signal, Split, Step } from "./types.ts";
import { locateQuote, parseProposal, verifyProposal, type Proposal } from "./verify.ts";

export interface InvestigateOptions {
  /** A vendor:model string Omega understands, e.g. google:gemini-3.5-flash. */
  model: string;
  /** The run is already known to have failed; only the place is in question. */
  knownFailed: boolean;
  /** Always name the most likely step, even when unsure. Used by the benchmarks. */
  mustLocate: boolean;
  /** How many characters of the run to put in the first message. */
  budgetChars: number;
  signals: Signal[];
  split: Split | null;
  /** The instructions most good runs of this agent ran under, given only when this run's are different. */
  usualInstructions?: string;
  /** Give up on one model turn after this long. Default four minutes. */
  timeoutMs?: number;
  /** Called with a short note each time a model turn fails and is retried. */
  onRetry?: (note: string) => void;
  /** Build the model provider yourself. Tests use this to run on a scripted model with no key. */
  providerFromModel?: (model: string) => ModelProvider;
}

/** What the model read and wrote. Its reasoning counts as written, since that is how it is billed. */
export interface Tokens {
  input: number;
  output: number;
  /** The part of what it read that came from the provider's cache, where one is reported. */
  cached: number;
}

type Usage = { inputTokens?: number; outputTokens?: number; reasoningTokens?: number; cacheReadInputTokens?: number } | undefined;

const count = (tokens: Tokens, usage: Usage): void => {
  tokens.input += usage?.inputTokens ?? 0;
  tokens.output += (usage?.outputTokens ?? 0) + (usage?.reasoningTokens ?? 0);
  tokens.cached += usage?.cacheReadInputTokens ?? 0;
};

export interface Investigation {
  proposal: Proposal | null;
  /** The proposal passed every check: the step exists and a quote from it is really there. */
  verified: boolean;
  evidence: Evidence[];
  problems: string[];
  /** Model requests used, including repair turns. */
  attempts: number;
  /** Tokens of the requests that were answered. */
  tokens: Tokens;
  model: string;
  error: string;
}

const stepBody = (step: Step): string => {
  const parts: string[] = [];
  if (step.text !== "") parts.push(step.text);
  if (step.args !== "") parts.push(`arguments: ${step.args}`);
  if (step.result !== "") parts.push(`result: ${step.result}`);
  if (step.error !== "") parts.push(`error: ${step.error}`);
  return parts.join("\n");
};

const stepHead = (step: Step): string =>
  `[${step.position}] ${step.actor || step.name} · ${step.kind}${step.kind === "TOOL" ? ` ${step.name}` : ""}${step.saidFailed ? " · recorded as OK, reply says it failed" : step.status === "ERROR" ? " · ERROR" : ""}`;

/** Write the run out for the model, cutting long steps evenly when it would not fit. */
export const renderRun = (run: Run, budgetChars: number): { text: string; cut: boolean } => {
  const bodies = run.steps.map(stepBody);
  const total = bodies.reduce((sum, body) => sum + body.length + 60, 0);
  let cut = false;
  let cap = Number.POSITIVE_INFINITY;
  if (total > budgetChars) {
    cut = true;
    cap = Math.max(240, Math.floor(budgetChars / Math.max(run.steps.length, 1)) - 60);
  }
  const lines = run.steps.map((step, i) => {
    const body = bodies[i]!;
    if (body.length <= cap) return `${stepHead(step)}\n${body}`;
    const head = body.slice(0, Math.floor(cap * 0.7));
    const tail = body.slice(body.length - Math.floor(cap * 0.3));
    return `${stepHead(step)}\n${head}\n[... ${body.length - cap} characters cut; read_steps shows all of it ...]\n${tail}`;
  });
  return { text: lines.join("\n\n"), cut };
};

export const INSTRUCTIONS = `You examine the recorded run of an AI agent, or of a team of agents, and find the first step where it went wrong.

What counts as the wrong step
- A step is wrong when what it did or said is itself the mistake: a statement no earlier step supports (invented, assumed, simulated or misread data), a result accepted without the check the task called for, a wrong tool, source, query or click, an action that breaks a rule the run was given, an error that was ignored, a wrong tool argument, part of the task dropped, or giving up while the task was still doable.
- The first wrong step is the earliest such step that the bad outcome depends on: had that one step been done right, the run could still have succeeded. Later steps that repeat, inherit or only reveal the mistake are not it.
- When a tool or page returned something poor because of how an agent asked, the wrong step is the agent's step that asked.
- Messages from the user or the system are never the wrong step.

How to work
1. Work out what the task needed and how the run ended.
2. Go through the steps in order. At each step taken by an agent, ask whether it was the right move given only what was known at that point.
3. Stop at the first step where it was not and the outcome depends on it. Check the steps before it once more: if an earlier step already made the same mistake, that earlier step is the answer.

What you may use
- Only the recorded steps. You do not know the expected answer, so judge each step against the task, the rules in the run, and what earlier steps actually returned.

Evidence
- Every finding needs a quote copied character for character from the step it is about, at most 200 characters, at least a full clause.
- You must quote the wrong step itself. If you cannot, you have not found it.
- Saying "unsure" is a correct answer when the record does not show a mistake.

Reply with one JSON object and nothing else:
{"failed": "yes" | "no" | "unsure", "first_wrong_step": <step number or null>, "cause": "<one or two plain sentences: what went wrong at that step and why it mattered>", "evidence": [{"step": <number>, "quote": "<exact words from that step>"}], "confidence": <0 to 1>}`;

/**
 * What each tool the run called said about itself. The agent chose its calls with these in front of
 * it, so whoever judges the calls reads them too: a tool that says "check the list before calling
 * again" makes a blind second call a mistake, and nothing else in the record says so.
 */
export const toolNotes = (run: Run): string =>
  run.tools && run.tools.length > 0
    ? run.tools.map((one) => `- ${one.name}: ${one.description.replace(/\s+/g, " ").trim().slice(0, 600)}`).join("\n").slice(0, 6000)
    : "";

/** What the reader and the second check are told when this run's instructions are not the good runs'. */
const otherInstructions = (usual: string): string =>
  `\nGood runs of this same agent ran under different instructions:\n${usual.slice(0, 6000)}\n` +
  "The good runs are the ones known to work, so where the two sets disagree theirs say what was meant to happen. " +
  "A step that follows this run's own instructions but goes against the good runs' instructions, or against what the user asked for, is a mistake.";

export const question = (run: Run, options: Pick<InvestigateOptions, "knownFailed" | "mustLocate" | "signals" | "split" | "usualInstructions">, rendered: { text: string; cut: boolean }): string => {
  const lines: string[] = [];
  lines.push(`Run ${run.id}, ${run.steps.length} steps.`);
  if (options.knownFailed) lines.push("This run is known to have failed: its final result was wrong. Find the first wrong step.");
  else lines.push("It is not known whether this run failed. Decide that first, then find the first wrong step if it did.");
  if (options.mustLocate) lines.push('Name the most likely step even if you are not certain, and say so with "confidence". Do not answer "unsure".');
  // Instructions that are a step of the run are in the listing below already.
  if (run.instructions && run.instructionsStep === undefined) lines.push(`\nInstructions the agent was running under:\n${run.instructions.slice(0, 6000)}`);
  if (options.usualInstructions) lines.push(`${otherInstructions(options.usualInstructions)} If you name such a step, say in the cause that this run's instructions led to it.`);
  if (toolNotes(run) !== "") lines.push(`\nWhat the description of each tool it called told the agent:\n${toolNotes(run)}`);
  if (run.task !== "") lines.push(`\nTask given to the agent:\n${run.task.slice(0, 4000)}`);
  if (options.signals.length > 0) {
    lines.push("\nChecks on the recorded structure already found:");
    for (const signal of options.signals) lines.push(`- ${signal.summary}`);
  }
  if (options.split && options.split.position !== null) {
    lines.push(`\nThe nearest good run of the same agent does the same steps up to step ${options.split.position - 1}; this run differs from step ${options.split.position}.`);
  }
  lines.push(rendered.cut
    ? "\nThe steps, with long ones shortened (use read_steps to read any step in full before you quote from a shortened part):\n"
    : "\nThe steps in full:\n");
  lines.push(rendered.text);
  return lines.join("\n");
};

const transient = (message: string): boolean => /\b(429|500|502|503|504)\b|rate.?limit|high demand|overloaded|unavailable|timeout|timed out|aborted|stream ended|incomplete|ECONNRESET|fetch failed/i.test(message);

/** A free model's requests-per-day limit. Waiting a minute does not help, so it is never retried. */
export const dailyLimit = (message: string): boolean => /PerDay/i.test(message);

const failure = (message: string): string => `${dailyLimit(message) ? "daily quota used up: " : ""}${message.slice(0, 300)}`;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Ask the investigator about one run, then check everything it says against the record. */
export const investigate = async (run: Run, options: InvestigateOptions): Promise<Investigation> => {
  const byPosition = new Map(run.steps.map((step) => [step.position, step]));

  const readSteps = tool({
    name: "read_steps",
    description: "Read the full recorded content of a range of steps of this run. Use it before quoting from a step that was shortened.",
    inputSchema: { from: "number", to: "number" },
    execute: async (input: { from: number; to: number }) => {
      const from = Math.max(1, Math.floor(input.from));
      const to = Math.min(run.steps.length, Math.max(from, Math.floor(input.to)), from + 7);
      let used = 0;
      const out: { step: number; who: string; content: string }[] = [];
      for (let position = from; position <= to; position++) {
        const step = byPosition.get(position);
        if (!step) continue;
        const content = stepBody(step).slice(0, Math.max(2000, 40_000 - used));
        used += content.length;
        out.push({ step: position, who: stepHead(step), content });
      }
      return { steps: out };
    }
  });

  const searchRun = tool({
    name: "search_run",
    description: "Find which steps of this run contain a piece of text. Returns step numbers with the words around each match.",
    inputSchema: { text: "string" },
    execute: async (input: { text: string }) => {
      const needle = input.text.toLowerCase().trim();
      const matches: { step: number; around: string }[] = [];
      if (needle.length < 2) return { matches };
      for (const step of run.steps) {
        const body = stepBody(step);
        const at = body.toLowerCase().indexOf(needle);
        if (at !== -1) matches.push({ step: step.position, around: body.slice(Math.max(0, at - 100), at + needle.length + 100) });
        if (matches.length >= 20) break;
      }
      return { matches };
    }
  });

  const rendered = renderRun(run, options.budgetChars);
  const agent = {
    name: "FirstfaultInvestigator",
    instructions: INSTRUCTIONS,
    model: options.model,
    tools: rendered.cut ? [readSteps, searchRun] : []
  };

  const result: Investigation = { proposal: null, verified: false, evidence: [], problems: [], attempts: 0, tokens: { input: 0, output: 0, cached: 0 }, model: options.model, error: "" };
  let prompt = question(run, options, rendered);

  for (let turn = 0; turn < 2; turn++) {
    let reply = "";
    for (let retry = 0; ; retry++) {
      try {
        result.attempts++;
        const output = await runAgent(agent, prompt, {
          run: { maxToolCalls: 8, signal: AbortSignal.timeout(options.timeoutMs ?? 240_000) },
          ...(options.providerFromModel ? { providerFromModel: options.providerFromModel } : {})
        });
        count(result.tokens, output.usage);
        reply = typeof output.content === "string" ? output.content : JSON.stringify(output.content);
        break;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (retry >= 6 || !transient(message) || dailyLimit(message)) {
          result.error = failure(message);
          return result;
        }
        options.onRetry?.(`turn failed (${message.replace(/\s+/g, " ").slice(0, 120)}), retry ${retry + 1}`);
        await sleep(Math.min(60_000, 10_000 * 2 ** retry));
      }
    }

    const proposal = parseProposal(reply);
    if (proposal === null) {
      result.problems = ["The reply was not a JSON object in the asked form."];
    } else {
      result.proposal = proposal;
      if (proposal.failed !== "yes") {
        result.problems = [];
        return result;
      }
      const checked = verifyProposal(run, proposal);
      result.evidence = checked.evidence;
      result.problems = checked.problems;
      result.verified = checked.ok;
      if (checked.ok) return result;
    }
    prompt = `${question(run, options, rendered)}\n\nYour earlier answer was not accepted:\n${result.problems.map((problem) => `- ${problem}`).join("\n")}\nAnswer again in the same JSON form. Quote exactly from the record, or answer "unsure".`;
  }
  return result;
};

export interface Challenge {
  /** "no" only counts when a quote that shows it was found in the record. */
  stands: "yes" | "no";
  /** What the mistake led to, when the claim stands and the second check could say. */
  effect: Effect | null;
  reason: string;
  evidence: Evidence[];
  /** The reply was read and, when it said "no", its quote checked out. */
  settled: boolean;
  attempts: number;
  tokens: Tokens;
  error: string;
}

const CHALLENGER = `You test a claim that another reviewer made about the recorded run of an AI agent. The claim names one step as the first wrong step and says why. Your job is to find out whether the record supports the claim. You are not asked to look for other faults.

The claim stands only if all three hold
1. The step really is a mistake, judged by the task, the rules the agent was given and what earlier steps had returned. Find the rule or the earlier result the claim relies on and read it again: does it say what the claim says it does?
2. The mistake was not put right later in the run.
3. The run ended worse because of it: something was done that should not have been, something needed was left undone, or the user was left with wrong information.

The claim does not stand when the rule or the data it cites says something else, when the agent did do what the claim says it did not, when the step was corrected before it had any effect, or when it made no difference to how the run ended.

If the claim stands, also say what the mistake led to. Pick one effect
- "wrong_change": a tool call changed something (booked, updated, cancelled, paid, refunded, sent) that the user did not ask for or the rules do not allow, or made the change with values the record shows are wrong.
- "not_done": something the user asked for and the rules allow was never done by the end of the run.
- "wrong_answer": the last information the user was left with says something the record contradicts.
- "process_only": the agent left out a question, a confirmation or a check it was told to make, but the changes it made and what the user was left with are what this user asked for and the rules allow.

Evidence
- If you say the claim does not stand, quote the words in the record that show it, copied character for character from one step, at most 200 characters. Use step 0 for the instructions or the task the agent was given.
- If you cannot find such words, the claim stands.

Reply with one JSON object and nothing else:
{"stands": "yes" | "no", "effect": "wrong_change" | "not_done" | "wrong_answer" | "process_only" | null, "reason": "<one or two plain sentences>", "evidence": [{"step": <number>, "quote": "<exact words from that step>"}]}`;

/** What a mistake led to, as the second check read it. */
export type Effect = "wrong_change" | "not_done" | "wrong_answer" | "process_only";
const EFFECTS = new Set<string>(["wrong_change", "not_done", "wrong_answer", "process_only"]);

const parseChallenge = (reply: string): { stands: "yes" | "no"; effect: Effect | null; reason: string; evidence: { step: number; quote: string }[] } | null => {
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
  const raw = String(o["stands"] ?? "").toLowerCase();
  if (raw !== "yes" && raw !== "no" && raw !== "true" && raw !== "false") return null;
  const evidence: { step: number; quote: string }[] = [];
  if (Array.isArray(o["evidence"])) {
    for (const item of o["evidence"]) {
      if (typeof item !== "object" || item === null) continue;
      const e = item as Record<string, unknown>;
      const step = Number(e["step"]);
      if (Number.isInteger(step) && typeof e["quote"] === "string") evidence.push({ step, quote: e["quote"] });
    }
  }
  const effect = String(o["effect"] ?? "").toLowerCase();
  return {
    stands: raw === "yes" || raw === "true" ? "yes" : "no",
    effect: EFFECTS.has(effect) ? (effect as Effect) : null,
    reason: String(o["reason"] ?? "").trim(),
    evidence
  };
};

/**
 * Where a quote given by the second check really is: the step it named or, failing that, the
 * step just after or just before it. A call and its reply are neighbouring steps, and a model
 * often gives the number of one with words from the other. The finding is kept under the step
 * the words are in, not the one that was named.
 */
const placeQuote = (run: Run, given: Step, named: number, quote: string): { position: number; field: Evidence["field"] } | null => {
  if (named === 0) {
    const field = locateQuote(given, quote);
    return field === null ? null : { position: 0, field };
  }
  for (const position of [named, named + 1, named - 1]) {
    const step = position < 1 ? undefined : run.steps.find((candidate) => candidate.position === position);
    if (!step) continue;
    const field = locateQuote(step, quote);
    if (field !== null) return { position, field };
  }
  return null;
};

/**
 * A second agent tries to knock a finding down before it is reported. It can only do so
 * with a quote that is really in the record; without one, the finding stands.
 */
export const challenge = async (run: Run, proposal: Proposal, options: InvestigateOptions): Promise<Challenge> => {
  const result: Challenge = { stands: "yes", effect: null, reason: "", evidence: [], settled: false, attempts: 0, tokens: { input: 0, output: 0, cached: 0 }, error: "" };
  const rendered = renderRun(run, options.budgetChars);
  const given: Step = {
    position: 0, recordedIndex: null, batch: 0, spanId: "", kind: "CUSTOM", name: "instructions", actor: "", status: "OK", error: "",
    args: "", result: "", text: `${run.instructions ?? ""}\n${run.task}\n${toolNotes(run)}`
  };
  const lines: string[] = [];
  lines.push(`Run ${run.id}, ${run.steps.length} steps.`);
  lines.push(`\nThe claim: the run failed, and step ${proposal.firstWrongStep} is the first wrong step. ${proposal.cause}`);
  for (const item of proposal.evidence) lines.push(`Quoted from step ${item.step}: "${item.quote.slice(0, 300)}"`);
  if (run.instructions && run.instructionsStep === undefined) lines.push(`\nInstructions the agent was running under (step 0):\n${run.instructions.slice(0, 6000)}`);
  if (options.usualInstructions) lines.push(otherInstructions(options.usualInstructions));
  if (toolNotes(run) !== "") lines.push(`\nWhat the description of each tool it called told the agent (step 0):\n${toolNotes(run)}`);
  if (run.task !== "") lines.push(`\nTask given to the agent (step 0):\n${run.task.slice(0, 4000)}`);
  lines.push(rendered.cut ? "\nThe steps, with long ones shortened:\n" : "\nThe steps in full:\n");
  lines.push(rendered.text);
  const base = lines.join("\n");
  let prompt = base;

  for (let turn = 0; turn < 2; turn++) {
    let reply = "";
    for (let retry = 0; ; retry++) {
      try {
        result.attempts++;
        const output = await runAgent(
          { name: "FirstfaultChallenger", instructions: CHALLENGER, model: options.model, tools: [] },
          prompt,
          {
            run: { maxToolCalls: 2, signal: AbortSignal.timeout(options.timeoutMs ?? 240_000) },
            ...(options.providerFromModel ? { providerFromModel: options.providerFromModel } : {})
          }
        );
        count(result.tokens, output.usage);
        reply = typeof output.content === "string" ? output.content : JSON.stringify(output.content);
        break;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (retry >= 6 || !transient(message) || dailyLimit(message)) {
          result.error = failure(message);
          return result;
        }
        options.onRetry?.(`challenge turn failed (${message.replace(/\s+/g, " ").slice(0, 120)}), retry ${retry + 1}`);
        await sleep(Math.min(60_000, 10_000 * 2 ** retry));
      }
    }
    const parsed = parseChallenge(reply);
    if (parsed === null) {
      prompt = `${base}\n\nYour earlier answer was not a JSON object in the asked form. Answer again.`;
      continue;
    }
    result.reason = parsed.reason;
    if (parsed.stands === "yes") {
      result.stands = "yes";
      result.effect = parsed.effect;
      result.settled = true;
      return result;
    }
    const found: Evidence[] = [];
    for (const item of parsed.evidence) {
      const at = placeQuote(run, given, item.step, item.quote);
      if (at !== null) found.push({ position: at.position, field: at.field, quote: item.quote.replace(/\s+/g, " ").trim().slice(0, 300), ...(at.position !== item.step ? { named: item.step } : {}) });
    }
    if (found.length > 0) {
      result.stands = "no";
      result.evidence = found;
      result.settled = true;
      return result;
    }
    prompt = `${base}\n\nYou said the claim does not stand, but none of your quotes is in the record at the step you named or the one next to it. Answer again in the same JSON form: quote exactly, or say the claim stands.`;
  }
  // Said "no" twice without a quote that checks out: the claim is not knocked down.
  result.stands = "yes";
  return result;
};
