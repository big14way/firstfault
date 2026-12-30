import { runAgent, tool } from "@future-agi/omega-core";
import type { Evidence, Run, Signal, Split, Step } from "./types.ts";
import { parseProposal, verifyProposal, type Proposal } from "./verify.ts";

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
  /** Give up on one model turn after this long. Default four minutes. */
  timeoutMs?: number;
  /** Called with a short note each time a model turn fails and is retried. */
  onRetry?: (note: string) => void;
}

export interface Investigation {
  proposal: Proposal | null;
  /** The proposal passed every check: the step exists and a quote from it is really there. */
  verified: boolean;
  evidence: Evidence[];
  problems: string[];
  /** Model requests used, including repair turns. */
  attempts: number;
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
  `[${step.position}] ${step.actor || step.name} · ${step.kind}${step.kind === "TOOL" ? ` ${step.name}` : ""}${step.status === "ERROR" ? " · ERROR" : ""}`;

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

const INSTRUCTIONS = `You examine the recorded run of an AI agent, or of a team of agents, and find the first step where it went wrong.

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

const question = (run: Run, options: InvestigateOptions, rendered: { text: string; cut: boolean }): string => {
  const lines: string[] = [];
  lines.push(`Run ${run.id}, ${run.steps.length} steps.`);
  if (options.knownFailed) lines.push("This run is known to have failed: its final result was wrong. Find the first wrong step.");
  else lines.push("It is not known whether this run failed. Decide that first, then find the first wrong step if it did.");
  if (options.mustLocate) lines.push('Name the most likely step even if you are not certain, and say so with "confidence". Do not answer "unsure".');
  if (run.instructions) lines.push(`\nInstructions the agent was running under:\n${run.instructions.slice(0, 6000)}`);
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

  const result: Investigation = { proposal: null, verified: false, evidence: [], problems: [], attempts: 0, model: options.model, error: "" };
  let prompt = question(run, options, rendered);

  for (let turn = 0; turn < 2; turn++) {
    let reply = "";
    for (let retry = 0; ; retry++) {
      try {
        result.attempts++;
        const output = await runAgent(agent, prompt, { run: { maxToolCalls: 8, signal: AbortSignal.timeout(options.timeoutMs ?? 240_000) } });
        reply = typeof output.content === "string" ? output.content : JSON.stringify(output.content);
        break;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (retry >= 4 || !transient(message)) {
          result.error = message.slice(0, 300);
          return result;
        }
        options.onRetry?.(`turn failed (${message.slice(0, 120)}), retry ${retry + 1}`);
        await sleep(Math.min(45_000, 5000 * 2 ** retry));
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
