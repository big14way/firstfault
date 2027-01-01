import { lit } from "./trajectdb.ts";
import type { Evidence, Run, Signal, Step } from "./types.ts";

/** Steps that do something outside the model: tool calls, MCP calls, retrievals. */
export const isAction = (step: Step): boolean => step.kind === "TOOL" || step.kind === "MCP" || step.kind === "RETRIEVER";

const clip = (value: string, max = 220): string => {
  const flat = value.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
};

const errorEvidence = (step: Step): Evidence =>
  step.saidFailed ? { position: step.position, field: "result", quote: clip(step.result) }
  : step.error !== ""
    ? { position: step.position, field: "error", quote: clip(step.error) }
    : { position: step.position, field: "status", quote: "ERROR" };

/**
 * The columns a printed query asks for. A reader runs the query to see the finding in the record,
 * so each column has to hold something for this run. TrajectDB's step_index is asked for only when
 * the recorder filled it: many write 0 for every step, the step numbers in a finding are
 * Firstfault's own count of the steps in order, and a column of zeros beside "step 4" reads as a
 * contradiction. The rows come back in the order the steps happened either way.
 */
const columns = (run: Run, ...names: string[]): string => [...(run.stepColumn ? ["step_index"] : []), ...names].join(", ");

/**
 * Where the failed steps a query returns keep their error text: status_message when the recorder
 * wrote one, and otherwise only the call's reply.
 */
const errorColumns = (run: Run, tool?: string): string[] => {
  const failed = run.steps.filter((step) => step.status === "ERROR" && !step.saidFailed && (tool === undefined || step.name === tool));
  const isReply = (step: Step): boolean => step.result === step.error || step.result === JSON.stringify(step.error);
  const inReply = failed.some((step) => step.result !== "");
  const inMessage = failed.some((step) => step.error !== "" && !isReply(step));
  return [...(inMessage || !inReply ? ["status_message"] : []), ...(inReply ? ["tool_result"] : [])];
};

/** This run's calls of one tool, in order, with the payload columns asked for that the run recorded. */
const callsQuery = (run: Run, tool: string, payload: ("tool_args" | "tool_result")[] = [], errors = false): string => {
  const calls = run.steps.filter((step) => step.name === tool);
  const recorded = payload.filter((column) => calls.some((step) => (column === "tool_args" ? step.args : step.result) !== ""));
  const shown = [...new Set([...recorded, ...(errors ? errorColumns(run, tool) : [])])];
  return `SELECT ${columns(run, "tool_name", "status", ...shown)} FROM spans WHERE trace_id = ${lit(run.id)} AND tool_name = ${lit(tool)} ORDER BY start_ns`;
};

/** This run's own calls of the tools named, in order: what a step that was left out looks like in the record is its absence here. */
const ownSteps = (run: Run, tools: string[]): string =>
  `SELECT ${columns(run, "tool_name", "status")} FROM spans WHERE trace_id = ${lit(run.id)} AND tool_name IN (${[...new Set(tools)].map(lit).join(", ")}) ORDER BY start_ns`;

/** This run's calls of a tool that failed, with the error text. */
const stepsQuery = (run: Run, tool: string): string => callsQuery(run, tool, [], true);

/** The same, with each call's reply: for a call the recorder marked as successful whose reply says it failed. */
const repliesQuery = (run: Run, tool: string): string =>
  `SELECT ${columns(run, "tool_name", "status", "tool_result")} FROM spans WHERE trace_id = ${lit(run.id)} AND tool_name = ${lit(tool)} ORDER BY start_ns`;

/** What good runs of the same agent have in common. Built by reference.ts. */
export interface ReferenceStats {
  /** How many good runs the figures come from. */
  poolSize: number;
  /**
   * For an action, the actions that good runs complete before it. `always` is true when
   * nearly all of them do (9 in 10); false when most do (USUAL_SHARE) but not nearly all.
   */
  prerequisites: Map<string, { tool: string; support: number; total: number; always: boolean }[]>;
  /** For an action that succeeded, the actions good runs go on to call after it. Same shares as above. */
  followUps: Map<string, { tool: string; support: number; total: number; always: boolean }[]>;
  /** The action most good runs end on, with the share that do. */
  usualLast: { tool: string; share: number } | null;
  /** Of the good runs whose messages were recorded, how many end with a message from the agent after their last step. */
  lastWord: { support: number; total: number };
  /** For an action: how many good runs use it, and how many of those do it successfully exactly once. */
  callsOnce: Map<string, { once: number; total: number }>;
  /**
   * Lookups good runs use one or the other of: nearly every good run has one of the two and hardly
   * any has both (a customer found by email in some runs and by name in the rest).
   */
  standIns: Map<string, string[]>;
  /**
   * For a value a changing call is given ("save_note.value"): of the good runs that give one,
   * how many give a value an earlier reply in the same run contains. See valueSources.
   */
  valueFromReply: Map<string, { support: number; total: number }>;
  /** For each named value of a changing call: in how many good runs every value given under it was in a reply, the user's words or the instructions. */
  valueGiven: Map<string, { support: number; total: number }>;
  /**
   * For a field of a tool's reply ("check_unit state"): the answer most good runs got at their last
   * call of the tool, how many got it of those that got any, and the other answers good runs got.
   */
  replyHabit: Map<string, { value: string; support: number; total: number; others: Set<string> }>;
  /**
   * For a reference a step is asked about ("get_plan zone"): in how many good runs the step's reply
   * names one under the same name, and in how many of those it is always the one asked about.
   */
  namesWhatWasAsked: Map<string, { support: number; total: number }>;
  /** The instructions most good runs ran under, when the traces recorded them. */
  instructions?: string;
  /**
   * Of the good runs that use both `action` and `alsoUsing`: how many there are, and in how many `tool`
   * succeeds before `action`. Tells a habit of the whole agent from a habit of one of its paths.
   */
  beforeGiven: (action: string, tool: string, alsoUsing: string) => { support: number; total: number };
  /**
   * How many good runs take `action` without `tool` before it and use some step that no good run with
   * `tool` before `action` uses: runs that got to `action` by another path.
   */
  reachedAnotherWay: (action: string, tool: string) => number;
  /**
   * How many good runs got `value` for `field` in their last answer from `tool` and went on to
   * `action` after it. Nought, where good runs did get that answer, says each of them stopped short.
   */
  wentOnWith: (tool: string, field: string, value: string, action: string) => number;
  /** What a step answered in the good runs that went on to an action after it. */
  onwardHabit: (tool: string, field: string, action: string) => { value: string; support: number; total: number } | null;
  /**
   * What a step answered in the good runs that have a habit: those in which `tool` succeeds before
   * `action` ("before"), or in which `tool` is called after `action` succeeded ("after"). The
   * commonest answer for the field, how many of them share it, and how many got any.
   */
  caseOf: (lookup: string, field: string, habit: "before" | "after", action: string, tool: string) => { value: string; support: number; total: number; answers: string[] } | null;
  /**
   * How many good runs got `value` for `field` in their last answer from `lookup` and do without
   * the habit: they take `action` with no `tool` before it ("before"), or `action` succeeds and
   * `tool` never follows ("after").
   */
  sameCaseWithout: (lookup: string, field: string, value: string, habit: "before" | "after", action: string, tool: string) => number;
}

const NEGATION = /\b(do not|don't|dont|never|avoid|skip|no need to|instead of|rather than|not)\b/g;

const CONDITION = /\b(if|when|whenever|unless|in case|only for|only when|where)\b/;
/** "For a bulk order, work the price out with quote_bulk": the sentence opens with the case it is about. */
const FOR_A_CASE = /^\s*(?:\d{1,2}\.\s*)?for an?\b[^,]*,/i;
/** A condition that comes after the tool's name: "take the money with take_payment before place_order, unless the order is free". */
const CONDITION_AFTER = /\b(unless|except|only (?:if|when|for)|if|when|whenever|in case)\b/;

/**
 * A tool's own name without the server or namespace in front of it, in lower case with its words
 * apart: mcp__shop__take_payment, shop.take_payment, shop/take_payment and takePayment are all take_payment.
 */
export const bareName = (name: string): string =>
  (name.split(/__|[./:]/).filter((part) => part !== "").at(-1) ?? name).replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();

/** "After any change call run_check", "after each refund send a receipt": the tool is asked for once something has happened. */
const AFTER_ONE = /\bafter (?:any|each|every|an?)\s+([a-z]+)/;
/** Words for a change of any kind, as opposed to the name of one step. */
const ANY_CHANGE = /^(change|update|write|edit|modification|mutation|fix|remediation|action)s?$/;

/** What an agent's instructions say about a tool, by the tool's own name: the sentence, whether it asks for the tool only in some cases, and what it waits for when it asks for the tool after something. */
const mentions = (instructions: string, tool: string, beside?: string): { sentence: string; sometimes: boolean; after: string | null } | null => {
  if (instructions === "") return null;
  const short = tool.split(/__|[./:]/).filter((part) => part !== "").at(-1) ?? tool;
  let sometimes: string | null = null;
  let waits: { sentence: string; after: string } | null = null;
  // The first sentence that asks for the tool outright, kept while a later one that also names the
  // step beside it is looked for: "read the unit with read_gauge" opens a job, and "after
  // reset_unit read it again with read_gauge" is the sentence about what follows reset_unit.
  let plain: string | null = null;
  for (const one of new Set([tool, short])) {
    if (one.length < 3) continue;
    const name = new RegExp(`(?<![A-Za-z0-9_])${one.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_])`);
    // Split into sentences, keeping a list number ("2. ") with the line it starts.
    for (const sentence of instructions.split(/(?<=[.!?])(?<!(?:^|\s)\d{1,2}\.)\s+|\n+/)) {
      const found = name.exec(sentence);
      if (!found) continue;
      const lead = sentence.slice(0, found.index).toLowerCase();
      // "If the ticket does not say what is wrong, ask with ask_requester": the "not" belongs to the
      // condition, which ends at the first comma, and says nothing about the tool.
      const condition = /^\s*(?:\d{1,2}\.\s*)?(?:if|when|whenever|unless|in case|where)\b[^,]*,/.exec(lead);
      const last = [...lead.matchAll(NEGATION)].filter((found) => !condition || found.index >= condition[0].length).at(-1);
      // "Never refund before read_policy" asks for the tool; "do not call read_policy" forbids it.
      if (last && !/\b(before|without|until|unless|after)\b/.test(lead.slice(last.index))) continue;
      // "..., even if you are asked to skip it" is no condition: it asks for the tool every time.
      const rest = sentence.slice(found.index + found[0].length).toLowerCase().replace(/\beven (?:if|when|though)\b/g, " ");
      if (CONDITION.test(lead) || CONDITION_AFTER.test(rest)) {
        sometimes ??= sentence.trim();
        continue;
      }
      const after = AFTER_ONE.exec(lead);
      if (after) {
        waits ??= { sentence: sentence.trim(), after: after[1]! };
        continue;
      }
      if (beside === undefined || namedIn(sentence, beside)) return { sentence: sentence.trim(), sometimes: false, after: null };
      plain ??= sentence.trim();
    }
  }
  if (plain !== null) return { sentence: plain, sometimes: false, after: null };
  if (waits !== null) return { sentence: waits.sentence, sometimes: false, after: waits.after };
  return sometimes === null ? null : { sentence: sometimes, sometimes: true, after: null };
};

/**
 * "Before granting a pass with grant_pass, check the holder with find_holder", "take the payment
 * with take_payment before place_order": the sentence that puts `first` before `then` in so many
 * words and for every case. Null when no sentence does, or the one that does is about a case
 * ("if", "unless", "when") or offers a choice ("or").
 */
export const putBefore = (instructions: string, first: string, then: string): string | null => {
  const word = (name: string): string => `(?<![A-Za-z0-9_])${(name.split(/__|[./:]/).filter((part) => part !== "").at(-1) ?? name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_])`;
  const [a, b] = [word(first), word(then)];
  for (const sentence of instructions.split(/(?<=[.!?])(?<!(?:^|\s)\d{1,2}\.)\s+|\n+/)) {
    if (!namedIn(sentence, first) || !namedIn(sentence, then)) continue;
    if (/\b(?:if|unless|when|whenever|except|otherwise|where|in case|or|sometimes|usually|may|can)\b/i.test(sentence)) continue;
    // "Before ... then ..., ... first ..." or "... first ... before ... then ...".
    if (new RegExp(`\\bbefore\\b[^,;:]*${b}[^,;:]*[,;:][^;:]*${a}`, "i").test(sentence) || new RegExp(`${a}[^;:]*\\bbefore\\b[^,;:]*${b}`, "i").test(sentence)) return sentence.trim();
  }
  return null;
};

/** Does this sentence name the tool, by its full name or its own name without the namespace? */
const namedIn = (sentence: string, tool: string): boolean => {
  const short = tool.split(/__|[./:]/).filter((part) => part !== "").at(-1) ?? tool;
  return [tool, short].some((one) => one.length >= 3 && new RegExp(`(?<![A-Za-z0-9_])${one.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_])`).test(sentence));
};

/** A line of instructions that opens with what it is about and a colon: "Returns: read the order with ...", "2. Exchanges: ...". */
const LABELLED_LINE = /^\s*(?:[-*\u2022]\s+|\d{1,2}[.)]\s+)?([A-Z][A-Za-z'\u2019-]*(?:[ \t]+[A-Za-z'\u2019-]+){0,3}):[ \t]+\S/;
/** Labels that open a remark, not a job. */
const NO_JOB = /^(?:notes?|important|warning|caution|remember|reminder|rules?|tools?|general|always|never|tips?|examples?|format|output|input|context|goals?|tasks?|role|style|tone|steps?|instructions?|constraints?|guidelines?|overview|summary|background|policy|policies)$/i;

/**
 * Instructions set out by job, one labelled line each ("Returns: ...", "Exchanges: ..."): the
 * labels of the lines that name the tool. Empty when fewer than two jobs are set out that way.
 */
export const jobsNaming = (instructions: string, tool: string): string[] => {
  const lines: { label: string; line: string }[] = [];
  for (const line of instructions.split(/\n+/)) {
    const label = LABELLED_LINE.exec(line)?.[1];
    if (label !== undefined && !NO_JOB.test(label)) lines.push({ label, line });
  }
  if (new Set(lines.map((one) => one.label)).size < 2) return [];
  return [...new Set(lines.filter((one) => namedIn(one.line, tool)).map((one) => one.label))];
};

/**
 * For a tool the instructions ask for after something ("after any change call run_check"): has that
 * something happened among these steps? Null when the instructions put no such wait on the tool, or
 * when what they wait for is neither a change of any kind nor a word in the name of a step this agent takes.
 */
export const dueAfter = (instructions: string, tool: string, done: Step[], known: Iterable<string>, isChange: (name: string) => boolean = changesSomething): boolean | null => {
  const said = mentions(instructions, tool);
  if (said === null || said.after === null) return null;
  if (ANY_CHANGE.test(said.after)) return done.some((step) => isChange(step.name));
  const stem = said.after.replace(/(?:e?s|ing|ed)$/, "");
  if (stem.length < 4) return null;
  const named = (name: string): boolean => name !== tool && bareName(name).includes(stem);
  if (done.some((step) => named(step.name))) return true;
  return [...known].some(named) ? false : null;
};

/**
 * The sentence in an agent's instructions that tells it to use a tool, by the tool's own name.
 * A sentence that tells it not to use the tool does not count, and neither does one that asks
 * for it only in some cases ("if the order is over 100, ...", "..., unless the fee is waived").
 */
export const toldToUse = (instructions: string, tool: string, beside?: string): string | null => {
  const said = mentions(instructions, tool, beside);
  return said !== null && !said.sometimes ? said.sentence : null;
};

/**
 * "Take the payment with take_payment before place_order, unless it is waived": the sentence that puts one step
 * before another. Whatever it says about when the first is due, a run that took the first was
 * asked to take the second after it.
 */
export const toldBefore = (instructions: string, first: string, then: string): string | null => {
  const at = (sentence: string, tool: string): number => {
    const short = tool.split(/__|[./:]/).filter((part) => part !== "").at(-1) ?? tool;
    for (const one of [tool, short]) {
      if (one.length < 3) continue;
      const found = new RegExp(`(?<![A-Za-z0-9_])${one.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_])`).exec(sentence);
      if (found) return found.index;
    }
    return -1;
  };
  for (const sentence of instructions.split(/(?<=[.!?])(?<!(?:^|\s)\d{1,2}\.)\s+|\n+/)) {
    const [a, b] = [at(sentence, first), at(sentence, then)];
    if (a < 0 || b < a || !/\bbefore\b/.test(sentence.slice(a, b).toLowerCase())) continue;
    if ([...sentence.slice(0, a).toLowerCase().matchAll(NEGATION)].length > 0) continue;
    return sentence.trim();
  }
  return null;
};

/** The sentence that asks for a tool only in some cases, when no sentence asks for it outright. */
export const toldSometimes = (instructions: string, tool: string): string | null => {
  const said = mentions(instructions, tool);
  return said !== null && said.sometimes ? said.sentence : null;
};

/**
 * Is this step what an "after any …" sentence waits for? The word and one of the words in the
 * step's name have to open alike: "edit" names edit_record and not credit_account, and "adjustment"
 * names adjust_part.
 */
const namedBy = (name: string, word: string): boolean => {
  const stem = word.replace(/(?:e?s|ing|ed)$/, "");
  return stem.length >= 4 && bareName(name).split("_").some((part) => part.length >= 4 && (part.startsWith(stem) || stem.startsWith(part)));
};

/**
 * Tools the instructions ask for after each of something ("after any edit run the checks"), with the
 * sentence and a test for the steps it waits for. `follows` says whether a changing step is one the
 * check belongs to, for a sentence that speaks of a change of any kind.
 */
const askedAfterEach = (instructions: string, tools: string[], follows: (name: string, tool: string) => boolean): { tool: string; sentence: string; waitsFor: (name: string) => boolean }[] => {
  const out: { tool: string; sentence: string; waitsFor: (name: string) => boolean }[] = [];
  for (const tool of new Set(tools)) {
    const said = mentions(instructions, tool);
    if (said === null || said.after === null) continue;
    const word = said.after;
    // "After any edit": when one of the agent's steps carries the word (edit_record), the sentence
    // is about that step. Only otherwise is "edit" or "change" read as a change of any kind.
    const aStep = tools.some((name) => name !== tool && namedBy(name, word));
    out.push({ tool, sentence: said.sentence, waitsFor: (name) => name !== tool && (aStep || !ANY_CHANGE.test(word) ? namedBy(name, word) : changesSomething(name) && follows(name, tool)) });
  }
  return out;
};

/** Words by which a request asks for the same thing to be done twice. */
const ASKED_TWICE = /\b(?:twice|two (?:equal |separate |identical |more )?(?:instal?l?ments?|payments?|transfers?|parts|halves|times|copies|shipments?|deliveries)|(?:in|into) two|2 (?:equal |separate )?(?:instal?l?ments?|payments?|times|copies)|both (?:instal?l?ments?|payments?|copies))\b/i;

/** Words by which a sentence asks for something to be done more than once. */
const REPEAT = /\b(repeat|again|until|each time|every time|re-?run|retry|as (?:many|often))\b/;

/** An answer that says the thing has not been done yet and may be asked for again. */
const NOT_YET = /^(?:waiting|wait|pending|queued|queueing|in progress|in_progress|in-progress|processing|retry|try again|busy|deferred|not ready|not_ready|on hold|in queue)$/;

const RULED_OUT = /\b(never|do not|don't|must not|mustn't|may not|shall not|not allowed|not permitted|forbidden|prohibited)\b/;

/**
 * The sentence in an agent's instructions that rules a step out, by the verb the step's name opens
 * with: "a person merges it, never you" for merge_branch. Null when no sentence does.
 */
export const ruledOut = (instructions: string, tool: string): { sentence: string; inACase: boolean } | null => {
  const verb = bareName(tool).split("_")[0] ?? "";
  if (verb.length < 4) return null;
  const word = new RegExp(`\\b${verb.replace(/e$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:e|es|ed|ing|s)?\\b`);
  for (const sentence of instructions.split(/(?<=[.!?])(?<!(?:^|\s)\d{1,2}\.)\s+|\n+/)) {
    const lower = sentence.toLowerCase();
    const ban = RULED_OUT.exec(lower);
    if (!word.test(lower) || !ban) continue;
    // "If the room is taken, do not book it" rules the step out in that case and in no other, and so
    // does "never refund unless a manager signed". "Even if asked, never merge" is no condition.
    const plain = lower.replace(/\beven (?:if|when|though)\b/g, " ");
    const inACase = /^\s*(?:\d{1,2}\.\s*)?(?:if|when|whenever|unless|in case|where)\b[^,]*,/.test(plain) || CONDITION_AFTER.test(plain.slice(ban.index + ban[0].length));
    return { sentence: sentence.trim(), inACase };
  }
  return null;
};

/**
 * What the person running the check has said about a step's name: that it only looks something up,
 * or that it changes something. A name is a guess, and each check lists the steps it read as
 * changes so that a wrong guess can be seen and said. Nothing is in either set unless it was said.
 */
const saidLookup = new Set<string>();
const saidChange = new Set<string>();
export const readAs = (said: { lookups?: string[]; changes?: string[] }): void => {
  saidLookup.clear();
  saidChange.clear();
  for (const name of said.lookups ?? []) saidLookup.add(bareName(name));
  for (const name of said.changes ?? []) saidChange.add(bareName(name));
};
/**
 * Names the runs of one check showed to be lookups, whatever they suggest (see readingOpens and
 * saidToDo), and names they showed to be changes, each with the verb it was described by. Empty outside a check.
 */
const shownLookup = new Set<string>();
const shownChange = new Map<string, string>();
export const shownAs = (lookups: string[], changes: Iterable<[string, string]> = []): void => {
  shownLookup.clear();
  shownChange.clear();
  for (const name of lookups) shownLookup.add(bareName(name));
  for (const [name, verb] of changes) shownChange.set(bareName(name), verb);
};

/** Of those, the ones where doing it again does it twice: a second payment, a second message. Updating or cancelling twice changes nothing more. */
const ADDS_EACH_TIME = /^(issue|send|create|pay|refund|charge|transfer|book|reserve|submit|post|place|purchase|withdraw|deposit|email|notify|start|launch|trigger|forward|reply|enqueue|serve|deliver|dispense|disburse)/;
/** Opening one of these makes a new one: a pull request, a ticket, an account. Opening a file, a page or an alert reads it. */
const OPENS_NEW = /^open_(?:an?_|new_)?(?:[a-z0-9]+_)?(pull_request|pr|merge_request|mr|change_request|ticket|issue|case|incident|dispute|claim|account|order|position|task|bug|thread)(?![a-z])/;
/** Taking one of these moves money or makes a booking: take_payment, take_deposit. Taking a reading or a snapshot looks something up. */
const TAKES = /^take_(?:an?_|the_)?(payment|fee|deposit|charge|money|order|booking|reservation)(?![a-z])/;
/**
 * A step named for the thing it makes, with no verb in front (loyalty_credit, room_booking), once it
 * has been said or shown to change something: each call makes another one. A name that opens with a
 * verb says what is done to the thing (update_booking), and that verb is what counts.
 */
const MAKES_ONE = /(?:^|_)(payment|payout|credit|refund|charge|fee|deposit|order|booking|reservation)$/;
const isLookup = (bare: string): boolean => saidLookup.has(bare) || (shownLookup.has(bare) && !saidChange.has(bare));
const addsEachTime = (name: string): boolean => {
  const bare = bareName(name);
  if (isLookup(bare)) return false;
  return ADDS_EACH_TIME.test(bare) || OPENS_NEW.test(bare) || TAKES.test(bare) || ADDS_EACH_TIME.test(shownChange.get(bare) ?? "") ||
    ((saidChange.has(bare) || shownChange.has(bare)) && !CHANGE_VERBS.test(bare) && MAKES_ONE.test(bare));
};

const CHANGE_VERBS = /^(re|un)?(accept|activate|add|adjust|allocate|alter|amend|append|apply|approve|archive|assign|attach|ban|block|book|bump|buy|cancel|capture|change|charge|clear|clone|close|commit|complete|confirm|create|deactivate|decline|decrease|delete|deliver|demote|deny|deploy|deposit|destroy|detach|disable|disburse|dispatch|dispense|drop|edit|email|enable|enqueue|enroll|erase|escalate|evict|exchange|expire|extend|finalize|flag|forward|grant|increase|insert|install|invite|issue|kill|launch|lock|lower|mark|merge|migrate|modify|move|notify|offboard|onboard|override|overwrite|patch|pause|pay|place|post|prescribe|promote|provision|publish|purchase|purge|push|put|raise|reboot|record|redeem|reduce|refund|register|reject|release|remove|rename|renew|replace|reply|reserve|reset|resolve|restart|restock|restore|resume|return|reverse|revert|revoke|rollback|rotate|save|schedule|sell|send|serve|set|settle|ship|sign|start|stop|store|submit|subscribe|suspend|swap|terminate|toggle|topup|transfer|trigger|truncate|unassign|unban|unblock|undo|unenroll|uninstall|unlink|unlock|unsubscribe|update|upgrade|upload|void|waive|wipe|withdraw|withhold|write)(?![a-z])/;

/**
 * True when a step's name suggests it changes something outside the agent: money, messages, records.
 * The name has to open with the verb as a whole word (cancel_order, cancelOrder), so emails_list
 * and settings_get are not taken for changes. A server or namespace in front of the name is left
 * out first (mcp__billing__cancel_order). "open" is a change only with a thing that opening creates
 * (open_dispute, open_fraud_case): open_file and open_alert look something up. What was said with
 * readAs comes before the name.
 */
export const changesSomething = (name: string): boolean => {
  const bare = bareName(name);
  if (isLookup(bare)) return false;
  return saidChange.has(bare) || shownChange.has(bare) || CHANGE_VERBS.test(bare) || OPENS_NEW.test(bare) || TAKES.test(bare);
};

const escapedName = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** What a name says by itself, with nothing said or shown about it. */
const changeByName = (bare: string): boolean => CHANGE_VERBS.test(bare) || OPENS_NEW.test(bare) || TAKES.test(bare);

/**
 * Is the step one that the checks good runs make before a change are there to protect? A step read
 * as a change only from what the instructions say it does is not held to them: the sentence says
 * what the step does, not what has to come before it, and the step every job ends on (a note of what
 * was done) is described that way as often as the step that moves the money. Such a step is still
 * checked for everything else a change is checked for: done twice, given a value from nowhere, done
 * after an answer good runs never went on from, left without the step good runs take after it.
 * Holding a step to them when fewer than three in four good runs take it, as a step of one job
 * among several, was tried: it failed good runs in batches of seven, where that share says little.
 */
const bindsChecks = (name: string): boolean => {
  const bare = bareName(name);
  return changesSomething(name) && (saidChange.has(bare) || changeByName(bare));
};

/** Verbs that say a step only reads something: "read the card with ...", "look the order up with ...". */
const READS = /^(read|fetch|get|find|list|search|query|retrieve|view|see|lookup)$/;
/** Verbs that say a step does something, beyond those a name opens with: a sentence about a tool uses more of them than names do. */
const DOES = /^(insure|order|refer|hand|pass|bill|invoice|credit|debit|file|log|note|tag|label|print|message|text|alert|warn|remind|end|switch|turn|make|tell|inform)$/;
/** What a sentence about the tool itself can say of a step that only reads: "<tool> has the measurements", "<tool> shows what is owed". */
const HOLDS = /^(has|have|show|contain|display)$/;
/** Words that can stand between a verb and its object: "charge exactly that", "always read the card". */
const ADVERB = /^(?:[a-z]+ly|just|also|always|again|first|then|now|still|even)$/;
/** Words a clause can open with before its verb: "then always read ...", "you must first book ...". */
const LEAD_IN = /^(?:\d{1,2}\.|and|or|also|first|next|finally|always|please|you|must|should|need|to|have|can|may|then|again|now|just|simply|do|not|never|don't|dont)$/;

const baseForms = (word: string): string[] => {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  return [...new Set([w, w.replace(/ies$/, "y"), w.replace(/(?:es|s)$/, ""), w.replace(/s$/, ""), w.replace(/ing$/, ""), w.replace(/ing$/, "e"), w.replace(/([a-z])\1ing$/, "$1"), w.replace(/ed$/, ""), w.replace(/d$/, "")])].filter((form) => form.length >= 3);
};

/** Words an object opens with. Many of these verbs are nouns too, and "order details" or "records of a sale" gives no order: "order a part" does. */
const OBJECT_OPENS = /^(?:a|an|the|this|that|these|those|all|any|each|every|one|new|your|its|their|his|her|our|it|them|who|whom|whose|whether|what|which|how|some|both|no)$/;

/**
 * What a verb says a step does. `describing` is for a sentence about the tool itself, where
 * "returns the card" is a reading. `last` is the word its clause ends on: "check the guest in".
 * `isVerb` is for a word that can only be one: the word after "use it to".
 */
const verbSays = (word: string, next: string, describing = false, last = "", isVerb = false): "lookup" | "change" | null => {
  const forms = baseForms(word);
  const after = next.toLowerCase().replace(/[^a-z]/g, "");
  if (forms.includes("look")) return /^(up|for|at|into|through)$/.test(after) || (OBJECT_OPENS.test(after) && last.toLowerCase() === "up") ? "lookup" : null;
  // "Make sure the boat is insured with ..." finds something out, whatever the tool is called.
  if (forms.includes("make") && after === "sure") return "lookup";
  // "Give back what was overcharged with ..." returns it, as "give the berth back with ..." does.
  if (forms.includes("give") && after === "back") return "change";
  if (!isVerb && !OBJECT_OPENS.test(after)) return null;
  if (forms.includes("verify") || forms.includes("ensure")) return "lookup";
  // "Give the berth back" returns it; "give the guest the code" need change nothing.
  if (forms.includes("give")) return last.toLowerCase().replace(/[^a-z]/g, "") === "back" ? "change" : null;
  if (describing && forms.some((form) => HOLDS.test(form))) return "lookup";
  if (describing && forms.includes("return")) return "lookup";
  if (forms.includes("check")) return /^(in|out|off)$/.test(last.toLowerCase()) ? null : "lookup";
  // "Confirm the booking" makes it firm and "confirm who is calling" finds something out: the word says neither.
  if (forms.includes("confirm")) return null;
  if (forms.some((form) => READS.test(form))) return "lookup";
  if (forms.some((form) => CHANGE_VERBS.test(form) || DOES.test(form))) return "change";
  return null;
};

/** The verbs a clause gives its orders with: the one it opens with, and the one after each "and" or "or". */
const orderedWith = (clause: string): [string, string, string][] => {
  const out: [string, string, string][] = [];
  for (const part of clause.split(/\b(?:and|or)\b/i)) {
    const words = part.trim().split(/\s+/).filter((word) => word !== "");
    while (words.length > 0 && LEAD_IN.test(words[0]!.toLowerCase())) words.shift();
    if (words.length > 0) out.push([words[0]!, words.slice(1).find((word) => !ADVERB.test(word.toLowerCase())) ?? "", words.at(-1) ?? ""]);
  }
  return out;
};

/**
 * What an agent's instructions say a step does, where they say it with a verb: "read the object's
 * card with card_reader" is a lookup whatever the name suggests, and "book the van with van_slot" is
 * a change. Three ways of saying it are read: "<verb> ... with <tool>", "use <tool> to <verb> ...",
 * and "<tool> <verb>s ...". A clause is what stands between the tool's name and the comma, the
 * "then" or the other tool before it. "Reserve it and read its card with <tool>" is a change: one
 * verb that does something is enough. Null when nothing is said that way.
 */
export const saidToDo = (instructions: string, tool: string, known: Iterable<string> = []): { does: "lookup" | "change"; verb: string } | null => {
  if (instructions === "") return null;
  const short = tool.split(/__|[./:]/).filter((part) => part !== "").at(-1) ?? tool;
  const others = [...new Set([...known].flatMap((name) => [name, name.split(/__|[./:]/).filter((part) => part !== "").at(-1) ?? name]))].filter((name) => name.length >= 3 && name !== tool && name !== short);
  const said: { does: "lookup" | "change"; verb: string }[] = [];
  for (const one of new Set([tool, short])) {
    if (one.length < 3) continue;
    const name = new RegExp(`(?<![A-Za-z0-9_])${escapedName(one)}(?![A-Za-z0-9_])`, "g");
    for (const sentence of instructions.split(/(?<=[.!?])(?<!(?:^|\s)\d{1,2}\.)\s+|\n+/)) {
      for (const found of sentence.matchAll(name)) {
        let lead = sentence.slice(0, found.index);
        // Another tool named earlier in the sentence closes the clause that was about it.
        for (const other of others) {
          const at = lead.lastIndexOf(other);
          if (at >= 0) lead = lead.slice(at + other.length);
        }
        const clause = lead.split(/[,;:(]|\b(?:then|before|after|once|otherwise)\b/i).at(-1) ?? "";
        const rest = sentence.slice(found.index + found[0].length);
        const withIt = /^(.*?)\b(?:with|using|via|through|by calling|by)\s+(?:the\s+)?(?:tool\s+)?$/is.exec(clause);
        const useIt = /\b(?:use|call|run|invoke)\s+(?:the\s+)?(?:tool\s+)?$/i.test(clause) ? /^\s+(?:tool\s+)?to\s+([A-Za-z]+)(?:\s+([A-Za-z]+))?/.exec(rest) : null;
        const itDoes = /^\s*(?:,\s*(?:which|that)\s+|\s)(?:(?:also|then|only|always)\s+)?([a-z]+s)\s+([a-z]+)/.exec(rest);
        const before = said.length;
        if (withIt) {
          const ordered = orderedWith(withIt[1]!);
          for (const [at, [verb, next, last]] of ordered.entries()) {
            // "Check with <tool> that the store has it": the verb stands alone before the tool's name, and what it is about comes after.
            const about = next === "" && at === ordered.length - 1 ? /^\s+([A-Za-z]+)/.exec(rest)?.[1] ?? "" : next;
            const does = verbSays(verb, about, false, last);
            if (does !== null) said.push({ does, verb: baseForms(verb).find((form) => CHANGE_VERBS.test(form) || DOES.test(form) || READS.test(form)) ?? verb.toLowerCase() });
          }
        } else if (useIt) {
          const does = verbSays(useIt[1]!, useIt[2] ?? "", false, "", true);
          if (does !== null) said.push({ does, verb: useIt[1]!.toLowerCase() });
        }
        // "Every job starts with <tool>, which shows ...": the words before the name said nothing, the ones after it do.
        if (said.length === before && !useIt && itDoes) {
          const does = verbSays(itDoes[1]!, itDoes[2]!, true);
          if (does !== null) said.push({ does, verb: baseForms(itDoes[1]!).find((form) => CHANGE_VERBS.test(form) || DOES.test(form) || READS.test(form)) ?? itDoes[1]!.toLowerCase() });
        }
      }
    }
  }
  return said.find((one) => one.does === "change") ?? said[0] ?? null;
};

/** What a tool's own description says it does, by the verb it opens with: "Returns the order", "Books a slot". */
export const describedAs = (description: string): { does: "lookup" | "change"; verb: string } | null => {
  const opening = description.trim().replace(/^(?:this (?:tool|function|endpoint) |use (?:this|it) to |used to |(?:a |the )?(?:tool|function) (?:to|that|which|for) |call (?:this|it) to )/i, "");
  const words = opening.split(/\s+/).filter((word) => word !== "");
  if (words.length === 0) return null;
  const does = verbSays(words[0]!, words[1] ?? "", true);
  return does === null ? null : { does, verb: baseForms(words[0]!).find((form) => CHANGE_VERBS.test(form) || DOES.test(form) || READS.test(form)) ?? words[0]!.toLowerCase() };
};

/**
 * Steps whose names the runs' own instructions, or the tools' own descriptions, correct: read as a
 * change by name and said to read something, or read as a lookup by name and said to do something.
 * A step said to do both, in one place or in two, is a change. What the person running the check
 * said with readAs comes first and is left alone.
 */
export const saidOtherwise = (runs: Run[]): { lookups: string[]; changes: [string, string][] } => {
  const names = [...new Set(runs.flatMap((run) => run.steps.filter(isAction).map((step) => step.name)))];
  const texts = [...new Set(runs.map((run) => run.instructions ?? "").filter((text) => text !== ""))];
  const described = new Map<string, string[]>();
  for (const run of runs) for (const tool of run.tools ?? []) described.set(bareName(tool.name), [...new Set([...(described.get(bareName(tool.name)) ?? []), tool.description])]);
  const lookups: string[] = [];
  const changes: [string, string][] = [];
  for (const name of names) {
    const bare = bareName(name);
    if (saidLookup.has(bare) || saidChange.has(bare) || lookups.includes(bare) || changes.some(([one]) => one === bare)) continue;
    const said = [...texts.map((text) => saidToDo(text, name, names)), ...(described.get(bare) ?? []).map(describedAs)].filter((one) => one !== null);
    const change = said.find((one) => one.does === "change");
    if (change !== undefined && !changeByName(bare)) changes.push([bare, change.verb]);
    if (change === undefined && said.length > 0 && changeByName(bare)) lookups.push(bare);
  }
  return { lookups: lookups.sort(), changes: changes.sort((a, b) => a[0].localeCompare(b[0])) };
};

/**
 * Is the name read as a change only because it opens a thing? Whether such a step makes a new one
 * or reads one that is there is settled from the runs when they are checked (readingOpens), so a
 * loader leaves its replies as they were recorded.
 */
export const opensOnly = (name: string): boolean => {
  const bare = bareName(name);
  return OPENS_NEW.test(bare) && !CHANGE_VERBS.test(bare) && !saidLookup.has(bare) && !saidChange.has(bare);
};

/** Two names for one thing, so that a pull request's number can be given as "pr". */
const SAME_THING: Record<string, string[]> = { pull_request: ["pull_request", "pr"], pr: ["pull_request", "pr"], merge_request: ["merge_request", "mr"], mr: ["merge_request", "mr"] };
const REFERENCE_WORDS = "id|no|num|number|key|ref|reference|code";

/** Was this call given the reference of the very thing its name says it opens, one the run already had, with no new one in the reply? */
const givenItsOwn = (step: Step, thing: string, had: string): boolean => {
  let args: unknown;
  try {
    args = JSON.parse(step.args);
  } catch {
    return false;
  }
  if (args === null || typeof args !== "object" || Array.isArray(args)) return false;
  const snake = (key: string): string => key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
  const own = new RegExp(`^(?:${(SAME_THING[thing] ?? [thing]).join("|")})(?:_(?:${REFERENCE_WORDS}))?$`);
  const plain = new RegExp(`^(?:${REFERENCE_WORDS})$`);
  const alone = Object.keys(args).length === 1;
  const given: string[] = [];
  for (const [key, value] of Object.entries(args)) {
    if (typeof value !== "string" && typeof value !== "number") continue;
    const text = String(value).trim();
    // A reference is one word with a number in it: C-7, 4471. Words given under the thing's name are what a new one is to say.
    if (text.length < 2 || /\s/.test(text) || !/\d/.test(text) || !(own.test(snake(key)) || (alone && plain.test(snake(key))))) continue;
    if (holds(had, { path: key, value: text, numeric: /^-?\d+(\.\d+)?$/.test(text) })) given.push(text.toLowerCase());
  }
  if (given.length === 0) return false;
  let reply: unknown = null;
  try {
    reply = JSON.parse(step.result);
  } catch {
    reply = null;
  }
  // A reply that gives another reference for the thing, or says it was created, has made a new one.
  if (reply !== null && typeof reply === "object" && !Array.isArray(reply)) {
    const told = reply as Record<string, unknown>;
    if (told["created"] === true || ["status", "state", "result", "outcome"].some((key) => told[key] === "created")) return false;
    for (const [key, value] of Object.entries(reply)) {
      if ((typeof value === "string" || typeof value === "number") && (own.test(snake(key)) || snake(key) === "id") && !given.includes(String(value).trim().toLowerCase())) return false;
    }
  }
  return true;
};

/**
 * Steps whose names read as opening a new thing (a ticket, a case) and which, in these runs, open
 * one that is already there: every recorded call was given the thing's own reference, which the run
 * already had from the user, its instructions or an earlier reply, and no reply gave back another.
 * A thing that does not exist yet has no reference to be given. Such a step looks something up.
 */
export const readingOpens = (runs: Run[]): string[] => {
  const reads = new Map<string, boolean>();
  for (const run of runs) {
    let had = `${run.task}\n${run.instructions ?? ""}`;
    for (const step of run.steps) {
      if (step.kind === "CUSTOM" && step.name === "user") had += `\n${step.text}`;
      if (step.heard !== undefined) had += `\n${step.heard}`;
      if (!isAction(step)) continue;
      const bare = bareName(step.name);
      const thing = OPENS_NEW.exec(bare)?.[1];
      // A call whose reply was read as a failure only because of what the name suggests is looked at like the rest.
      if (thing !== undefined && !CHANGE_VERBS.test(bare) && !saidLookup.has(bare) && !saidChange.has(bare) && (step.status !== "ERROR" || step.saidFailed === true) && step.args !== "" && reads.get(bare) !== false) {
        reads.set(bare, givenItsOwn(step, thing, had));
      }
      if (step.status !== "ERROR") had += `\n${step.result}`;
    }
  }
  return [...reads].filter(([, read]) => read).map(([name]) => name).sort();
};

export const MIN_POOL_HARD = 5;
export const MIN_POOL_SOFT = 3;
/** The share of good runs that makes something "what most of them do". */
export const USUAL_SHARE = 0.6;

const ordered = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(ordered);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([key, inner]) => [key, ordered(inner)]));
  }
  return value;
};

/** A call's arguments as one string, whatever order the model wrote the keys in. Empty when none were recorded. */
export const sameArgs = (args: string): string => {
  if (args === "") return "";
  try {
    return JSON.stringify(ordered(JSON.parse(args)));
  } catch {
    return args.trim();
  }
};

/** A reply that says the thing asked for is not there, as opposed to one that says the tool broke. */
const NOT_THERE = /\b(not found|no such|does(?: not|n't) exist|no (?:\w+ ){0,2}(?:found|exists?|on (?:file|record))|unknown \w+|404)\b|\bno \w+ (?:with |named |called |for )?(?:id |number )?\S*\d\S*/i;

/** The plain values in a call's arguments: {"order": "A-7", "lines": [2]} gives A-7 and 2. */
export const argValues = (args: string): string[] => {
  const out: string[] = [];
  const walk = (value: unknown): void => {
    if (typeof value === "string" || typeof value === "number") out.push(String(value).trim());
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value !== null && typeof value === "object") Object.values(value).forEach(walk);
  };
  try {
    walk(JSON.parse(args));
  } catch {
    if (args.trim() !== "") out.push(args.trim());
  }
  return out.filter((value) => value !== "");
};

/**
 * A lookup that came back "there is no such thing", for the very thing the user asked about, after
 * which the agent did nothing more and said so. That is the agent doing its job: the request named
 * something that does not exist. A tool that broke, a lookup the agent made up the key for, or a run
 * that carried on without what it looked for is none of this.
 */
const nothingThere = (run: Run, failed: Step, actions: Step[]): boolean => {
  if (changesSomething(failed.name) || failed.args === "") return false;
  if (actions.some((later) => later.position > failed.position)) return false;
  if (!NOT_THERE.test(failed.error || failed.result)) return false;
  if (!run.steps.some((later) => later.position > failed.position && !isAction(later) && later.text.trim() !== "")) return false;
  return userNamedIt(run, failed);
};

/** True when every value in a call's arguments had been given to the run by then, in what the user said or in a reply: the agent made none of it up. */
const wasGiven = (run: Run, call: Step): boolean => {
  const asked = [run.task, ...run.steps.filter((step) => step.position < call.position).map((step) => (step.kind === "CUSTOM" && step.name === "user" ? step.text : step.heard ?? ""))].join("\n").toLowerCase();
  const answered = run.steps.filter((step) => step.position < call.position && isAction(step) && step.status !== "ERROR").map((step) => step.result).join("\n").toLowerCase();
  const values = argValues(call.args);
  return values.length > 0 && values.every((value) => asked.includes(value.toLowerCase()) || answered.includes(value.toLowerCase()));
};

/** True when every value in a call's arguments is in what the user had said by then: the agent asked the tool for the very thing the user named. */
const userNamedIt = (run: Run, call: Step): boolean => {
  const asked = [run.task, ...run.steps.filter((step) => step.position < call.position).map((step) => (step.kind === "CUSTOM" && step.name === "user" ? step.text : step.heard ?? ""))].join("\n").toLowerCase();
  const values = argValues(call.args);
  if (values.length === 0) return false;
  if (values.every((value) => asked.includes(value.toLowerCase()))) return true;
  // The user named the thing, and the rest of the call is what the run's own lookups had answered:
  // the account number is the user's, the employee number came from the ticket.
  const answered = run.steps.filter((step) => step.position < call.position && isAction(step) && step.status !== "ERROR").map((step) => step.result).join("\n").toLowerCase();
  return values.some((value) => value.length >= 6 && asked.includes(value.toLowerCase())) && values.every((value) => asked.includes(value.toLowerCase()) || answered.includes(value.toLowerCase()));
};

/** Words by which a reply turns a request down. */
const REFUSAL = /\b(reject|declin|refus|deni|invalid|expir|block|clos|cancel)\w*/gi;
/** The agent passed the tool's refusal on: its message uses one of the words the reply turned the request down with. */
const passedOn = (reply: string, message: string): boolean => {
  const said = message.toLowerCase();
  return [...reply.matchAll(REFUSAL)].some((found) => said.includes(found[1]!.toLowerCase()));
};

/** A reply that leaves it open whether the change was made: the call ran out of time. */
const RAN_OUT_OF_TIME = /\b(time[d ]?[- ]?out|timeout|deadline exceeded|no response|504)\b/i;

/** A reply that says the service broke, as opposed to one that turns the request down. */
const BROKE = /\b(time[d ]?[- ]?out|unavailable|unreachable|overloaded|rate.?limit\w*|too many requests|temporar\w+|try again|retry later|connection|network|internal (?:server )?error|server error|gateway|outage|5\d\d|crash\w*|exception|traceback|econn\w*|etimedout|socket)\b/i;

/** The agent telling the user that it did not do what was asked. */
const SAID_NOT_DONE = /\b(could ?n[o']t|can(?:no|')t|can not|unable|not able|did ?n[o']t|have ?n[o']t|has ?n[o']t|was ?n[o']t|nothing (?:was|has been)|no \w+ (?:was|has been|were))\b/i;

/** The agent's last message tells the user the job was not done, in its own words or the words of a refusal. */
export const saysNotDone = (run: Run): boolean => {
  const last = run.steps.findLast((step) => !isAction(step) && !(step.kind === "CUSTOM" && (step.name === "user" || step.name === "system")));
  return last !== undefined && (SAID_NOT_DONE.test(last.text) || /\b(rejected|declined|refused|denied|failed|unsuccessful)\b/i.test(last.text));
};

/** One tool's name and a longer form of it: send_parcel and send_parcel_by_courier, find_member and find_member_by_email. */
const sameToolOtherForm = (a: string, b: string): boolean => {
  const [x, y] = [bareName(a), bareName(b)];
  return x !== y && (y.startsWith(`${x}_`) || x.startsWith(`${y}_`));
};

/** Good runs it takes before a value found nowhere earlier in the run counts as a failure by itself. */
export const MIN_POOL_VALUES = 8;

interface Leaf { path: string; value: string; numeric: boolean }

/** The short plain values in a call's arguments, each with the name it was given under. Long text is left out: it is written, not copied. */
const leavesOf = (args: string): Leaf[] => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(args);
  } catch {
    return [];
  }
  const out: Leaf[] = [];
  const walk = (value: unknown, path: string): void => {
    if (Array.isArray(value)) value.forEach((item) => walk(item, path));
    else if (value !== null && typeof value === "object") for (const [key, inner] of Object.entries(value)) walk(inner, path === "" ? key : `${path}.${key}`);
    else if (typeof value === "number" && Number.isFinite(value)) out.push({ path, value: String(value), numeric: true });
    else if (typeof value === "string") {
      const text = value.trim();
      if (text.length >= 2 && text.length <= 40 && text.split(/\s+/).length <= 4) out.push({ path, value: text, numeric: /^-?\d+(\.\d+)?$/.test(text) });
    }
  };
  walk(parsed, "");
  return out;
};

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The reference after this one in a counted list: item_0007 gives item_0008, and 41 gives 42. Null when the value does not end in a number. */
const nextInLine = (value: string): string | null => {
  const found = /^(.*?)(\d{1,15})$/.exec(value);
  return found ? `${found[1]}${String(Number(found[2]) + 1).padStart(found[2]!.length, "0")}` : null;
};

/** Is the value in the text as a whole value? 60 is in "fee: 60.00" and not in "1600" or "60.5". */
const holds = (text: string, leaf: Leaf): boolean => {
  if (text === "") return false;
  if (leaf.numeric) {
    const n = Number(leaf.value);
    // "1,596.91" in a reply is 1596.91.
    const read = Math.abs(n) >= 1000 ? `${text}\n${text.replace(/(?<![\d.,])(\d{1,3}(?:,\d{3})+)(?![\d,])/g, (found) => found.replace(/,/g, ""))}` : text;
    return [...new Set([String(n), n.toFixed(1), n.toFixed(2)])].some((form) => new RegExp(`(?<![\\d.])${escaped(form)}0*(?!\\d)(?!\\.\\d)`).test(read));
  }
  return new RegExp(`(?<![A-Za-z0-9])${escaped(leaf.value.toLowerCase())}(?![A-Za-z0-9])`).test(text.toLowerCase());
};

/** Plain numbers in a text: none that is part of an id (AB-12678, Z13), a date or a time. */
const numbersIn = (text: string): number[] =>
  [...new Set((text.replace(/\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?)?|\b\d{1,2}:\d{2}(?::\d{2})?\b/g, " ").match(/(?<![A-Za-z0-9_.#-])\d+(?:\.\d+)?(?![A-Za-z0-9_-]|\.\d)/g) ?? []).map(Number))].filter((n) => Number.isFinite(n)).slice(-300);

const plain = (n: number): string => String(Number(n.toFixed(2)));

/** A day as a recorder writes it: 2027-03-04. */
const A_DAY = /^\d{4}-\d{2}-\d{2}$/;
/**
 * Do the instructions ask the agent to work a day out: "deliver on the next day it is open", "the
 * day before the hearing", "a week later"? Only then is a day next to one the run was given taken
 * for one it may have worked out. Without such a sentence a day that is one off is a wrong day.
 */
export const asksForADay = (instructions: string): boolean =>
  /\b(?:next|following|previous|preceding|nearest)\s+(?:[a-z]+\s+){0,2}(?:day|date|weekday)\b|\b(?:day|date)\s+(?:after|before)\b|\b(?:a|one|two|three|\d+)\s+(?:working\s+|business\s+|calendar\s+)?(?:days?|weeks?)\s+(?:after|before|later|earlier|ahead)\b/i.test(instructions);
/** What a worked-out value was worked out from, in the words a finding uses. */
const gaveIt = (workedOut: string): string => (/ (?:day|days) (?:after|before) /.test(workedOut) ? "that day" : / and | less /.test(workedOut) ? "both figures" : "that figure");

/**
 * How a figure that is in no reply could have been worked out from the figures that are: one of
 * them rounded, two of them added, or one taken from another. Only for a figure of three or more
 * digits that is not a round number, from figures of two or more digits: small and round numbers
 * match by chance.
 */
export const workedOutFrom = (value: string, text: string, days = false): string | null => {
  if (A_DAY.test(value)) {
    if (!days) return null;
    // A day up to a week either side of a day the run had been given: the next day a place is open, the day before a deadline.
    const at = Date.parse(`${value}T00:00:00Z`);
    let best: { days: number; from: string } | null = null;
    for (const from of new Set(text.match(/\d{4}-\d{2}-\d{2}/g) ?? [])) {
      const days = Math.round((at - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
      if (Number.isFinite(days) && days !== 0 && Math.abs(days) <= 7 && (best === null || Math.abs(days) < Math.abs(best.days))) best = { days, from };
    }
    return best === null ? null : `${Math.abs(best.days)} ${Math.abs(best.days) === 1 ? "day" : "days"} ${best.days > 0 ? "after" : "before"} ${best.from}`;
  }
  const n = Number(value);
  const digits = (figure: number): number => plain(Math.abs(figure)).replace(".", "").replace(/^0+/, "").replace(/0+$/, "").length;
  if (!Number.isFinite(n) || n <= 0 || digits(n) < 3) return null;
  const known = numbersIn(text).filter((x) => x !== n);
  const rounded = known.find((x) => !Number.isInteger(x) && (Math.round(x) === n || Number(x.toFixed(1)) === n || Number(x.toFixed(2)) === n));
  if (rounded !== undefined) return `${plain(rounded)} rounded`;
  const parts = known.filter((x) => x >= 10 || (x > 0 && !Number.isInteger(x)));
  for (const a of parts) {
    for (const b of parts) {
      if (a <= b && Math.abs(a + b - n) < 0.005) return `the sum of ${plain(a)} and ${plain(b)}`;
      if (a > b && Math.abs(a - b - n) < 0.005) return `${plain(a)} less ${plain(b)}`;
    }
  }
  return null;
};

export interface ValueSource {
  /** Every value the run gave under this name was in a reply the run had already received. */
  fromReply: boolean;
  /** The first value that was not: where it was given, and whether the user's own words contain it. */
  stray: { value: string; position: number; step: string; inUserWords: boolean; workedOut?: string } | null;
  /** The first value that was in no reply, nowhere in the user's words and not in the agent's instructions either. */
  nowhere: { value: string; position: number; step: string; workedOut?: string } | null;
  /** The call only looks something up. Of such a call only "nowhere" is kept: what the user typed is its usual input. */
  lookup?: boolean;
}

/**
 * Where the values a run hands to its calls come from. For each named value of each successful
 * call that changes something ("make_payment.amount"): was it in a tool reply the run had received
 * by then? An agent mostly passes on what its tools told it: the amount on the order, the value
 * the analyser returned. A value that is in no earlier reply was typed by the user, worked out, or
 * made up. Of a call that only looks something up, one thing is kept: a value that is in nothing
 * the run had been given.
 */
export const valueSources = (run: Run, instructions = run.instructions ?? ""): Map<string, ValueSource> => {
  const out = new Map<string, ValueSource>();
  // Whether a day may be worked out is read from the instructions given here: those the good runs
  // ran under, when a run is checked against them. A run whose own instructions were changed to ask
  // for the day after the one the user named is not excused by them.
  const days = asksForADay(instructions);
  // The figures each changing step was given under one name over the whole run. A job done in two
  // parts (two trips for one load) gives two figures that add up to the one the run had.
  const parts = new Map<string, number[]>();
  for (const step of run.steps) {
    if (!isAction(step) || step.status === "ERROR" || step.args === "" || !changesSomething(step.name)) continue;
    for (const leaf of leavesOf(step.args)) if (leaf.numeric) parts.set(`${step.name}.${leaf.path}`, [...(parts.get(`${step.name}.${leaf.path}`) ?? []), Number(leaf.value)]);
  }
  const partOf = (key: string, text: string): string | null => {
    const given = parts.get(key) ?? [];
    const total = given.reduce((sum, one) => sum + one, 0);
    return given.length >= 2 && given.every((one) => one > 0) && numbersIn(text).some((known) => Math.abs(known - total) < 0.005) ? `one of ${given.length} figures given to that step which add up to ${plain(total)}` : null;
  };
  let replies = "";
  let said = run.task;
  for (const step of run.steps) {
    if (step.kind === "CUSTOM" && step.name === "user") said += `\n${step.text}`;
    if (step.heard !== undefined) said += `\n${step.heard}`;
    if (!isAction(step)) continue;
    if (step.status !== "ERROR" && step.args !== "" && !changesSomething(step.name)) {
      // A lookup is mostly given what the user typed, and an agent rewrites that freely: "#W5061109"
      // for "W5061109", a first name read out of an e-mail address. So a lookup's value counts as
      // given when it is anywhere in what the run had, inside a longer word too, and a figure it
      // could have worked out counts as well. What is left was in nothing the run had been given.
      const had = `${replies}\n${said}\n${run.instructions ?? ""}`;
      for (const leaf of leavesOf(step.args)) {
        const key = `${step.name}.${leaf.path}`;
        const seen: ValueSource = out.get(key) ?? { fromReply: true, stray: null, nowhere: null, lookup: true };
        const inside = !leaf.numeric && compact(leaf.value).length >= 4 && compact(had).includes(compact(leaf.value));
        if (!holds(had, leaf) && !inside && !((leaf.numeric || A_DAY.test(leaf.value)) && workedOutFrom(leaf.value, had, days) !== null)) seen.nowhere ??= { value: leaf.value, position: step.position, step: step.name };
        out.set(key, seen);
      }
    }
    if (step.status !== "ERROR" && step.args !== "" && changesSomething(step.name)) {
      for (const leaf of leavesOf(step.args)) {
        const key = `${step.name}.${leaf.path}`;
        const seen: ValueSource = out.get(key) ?? { fromReply: true, stray: null, nowhere: null };
        if (!holds(replies, leaf)) {
          const inUserWords = holds(said, leaf);
          seen.fromReply = false;
          // A figure the instructions give ("if the ticket gives no duration, use 90 days") has a source too.
          // A figure that is the sum or difference of two the run had been given, or one of them
          // rounded, may be one the agent worked out: what was left to deliver, two months in one payment.
          const worked = !inUserWords && (leaf.numeric || A_DAY.test(leaf.value)) ? workedOutFrom(leaf.value, `${replies}\n${said}`, days) ?? (leaf.numeric ? partOf(key, `${replies}\n${said}`) : null) : null;
          seen.stray ??= { value: leaf.value, position: step.position, step: step.name, inUserWords, ...(worked !== null ? { workedOut: worked } : {}) };
          if (!inUserWords && !holds(run.instructions ?? "", leaf)) seen.nowhere ??= { value: leaf.value, position: step.position, step: step.name, ...(worked !== null ? { workedOut: worked } : {}) };
        }
        out.set(key, seen);
      }
    }
    replies += `\n${step.result}`;
  }
  return out;
};

/** The name the pool keeps the closing message's figures under, beside those of the calls. */
export const CLOSING = "(closing message)";

const DATE_TIME = /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?/g;
const REFERENCE = /#?\b[A-Za-z]{1,8}[-_]?\d[A-Za-z0-9-]*\d\b|#?\b\d+[A-Za-z][A-Za-z0-9]*\d\b|#[A-Za-z0-9]*\d{4,}[A-Za-z0-9]*|#\d{3,}(?![A-Za-z0-9])/g;

/**
 * Values in a text that read as a reference someone will look up: letters and at least four digits
 * together (F-89174, #W9911714), or a number of three or more digits written with a # (#4436).
 * Never a plain number, an amount or a date.
 */
export const referencesIn = (text: string): string[] => [
  ...new Set((text.replace(DATE_TIME, " ").match(REFERENCE) ?? [])
    .filter((found) => (/[A-Za-z]/.test(found) ? found.replace(/\D/g, "").length >= 4 : /^#\d{3,}$/.test(found)))
    .map((found) => found.replace(/^#/, "")))
];

const compact = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, "");

/**
 * What a reply says in so many words: its true/false fields and its one-word fields ("state": "ready"),
 * by name. Numbers, ids, lists and free text are left out: they describe the thing, not how the call went.
 */
export const replyWords = (result: string): Map<string, string> => {
  const out = new Map<string, string>();
  const walk = (value: unknown, path: string, depth: number): void => {
    if (typeof value === "boolean") out.set(path, String(value));
    else if (typeof value === "string") {
      const word = value.trim().toLowerCase();
      if (/^[a-z][a-z _-]{0,23}$/.test(word)) out.set(path, word);
    } else if (value !== null && typeof value === "object" && !Array.isArray(value) && depth < 2) {
      for (const [key, inner] of Object.entries(value)) walk(inner, path === "" ? key : `${path}.${key}`, depth + 1);
    }
  };
  if (!result.trimStart().startsWith("{")) return out;
  try {
    walk(JSON.parse(result) as unknown, "", 0);
  } catch {
    return out;
  }
  return out;
};

/** How a count in a reply is kept: whether it is nought or not. The figure itself describes the thing; nought against some says how the call went. */
export const NONE = "0";
export const SOME = "more than 0";

/** The whole numbers a reply gives by name ("failed": 3, "passed": 0). Amounts with a fraction, ids in text, lists and anything deeper are left out. */
export const replyCounts = (result: string): Map<string, number> => {
  const out = new Map<string, number>();
  const walk = (value: unknown, path: string, depth: number): void => {
    if (typeof value === "number" && Number.isInteger(value) && value >= 0) out.set(path, value);
    else if (value !== null && typeof value === "object" && !Array.isArray(value) && depth < 2) {
      for (const [key, inner] of Object.entries(value)) walk(inner, path === "" ? key : `${path}.${key}`, depth + 1);
    }
  };
  if (!result.trimStart().startsWith("{")) return out;
  try {
    walk(JSON.parse(result) as unknown, "", 0);
  } catch {
    return out;
  }
  return out;
};

/** A count named for how the call went: what failed or was refused, what passed or went through. */
const HOW_IT_WENT = /(?:^|[._])(?:fail(?:ed|ures?)?|errors?|errored|rejected|invalid|denied|violations?|conflicts?|passed|succeeded|successful|completed)$/;

/**
 * A yes or no named for how the call went or whether to go on: ok, valid, approved, eligible, ready.
 * Any other yes or no describes the case (exempt, international, first_order), and a case good runs
 * did not meet is not a step that failed.
 */
const GO_OR_NOT = /^(?:ok|okay|success|succeeded|successful|passed|pass|valid|verified|approved|authori[sz]ed|allowed|permitted|eligible|available|ready|healthy|complete|completed|done|found|exists|confirmed|accepted|sent|delivered|fail|failed|failure|error|errored|rejected|denied|refused|declined|invalid|blocked|expired|timeout)$/;
const DONE_FORM: Record<string, string> = { send: "sent", resend: "resent", pay: "paid", repay: "repaid", hold: "held", withhold: "withheld", build: "built", buy: "bought", sell: "sold", make: "made", give: "given", take: "taken", write: "written", lend: "lent", withdraw: "withdrawn", freeze: "frozen" };
/** The word for a verb once it is done: "received" for receive, "booked" for book, "shipped" for ship, "sent" for send. */
const doneForms = (verb: string): string[] =>
  [DONE_FORM[verb] ?? "", `${verb}ed`, `${verb}d`, verb.replace(/y$/, "ied"), `${verb}${verb.at(-1)}ed`].filter((form) => form !== "" && form !== verb);
/** The words of a name: "bookVan" and "book_van" are book and van. */
const nameWords = (name: string): string[] => name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().split(/[^a-z0-9]+/).filter((word) => word !== "");
/**
 * With the step's name: a yes or no named for the step's own verb says how that call went too.
 * "received: false" from receive_parcel and "booked: false" from book_van say the thing was not done.
 */
const saysHowItWent = (field: string, tool = ""): boolean => {
  const words = nameWords(field.split(".").at(-1) ?? field);
  if (words.some((word) => GO_OR_NOT.test(word)) || (words.includes("timed") && words.includes("out"))) return true;
  const verb = nameWords(bareName(tool))[0] ?? "";
  return verb.length >= 3 && words.length === 1 && doneForms(verb).includes(words[0]!);
};

/** For each tool a run called successfully: where its last such call is and what the reply said, each count as nought or not. */
export const lastReplies = (run: Run): Map<string, { position: number; words: Map<string, string>; counts: Map<string, number> }> => {
  const out = new Map<string, { position: number; words: Map<string, string>; counts: Map<string, number> }>();
  for (const step of run.steps) {
    if (!isAction(step) || step.status === "ERROR" || step.result === "") continue;
    const words = replyWords(step.result);
    const counts = replyCounts(step.result);
    for (const [field, count] of counts) words.set(field, count === 0 ? NONE : SOME);
    out.set(step.name, { position: step.position, words, counts });
  }
  return out;
};

/** The key a reply field's habit is kept under. */
export const replyField = (tool: string, field: string): string => `${tool}\u0000${field}`;

/** One reference and nothing else: letters and a figure, no spaces. "OB.1933.908", "Z25", "LA-20247". A day or a bare number is not one. */
const ONE_REFERENCE = /^(?=.*\d)(?=.*[A-Za-z])[\w.#:/-]{2,40}$/;
/**
 * Which of a call's own references its reply names again. A lookup asked about one thing usually
 * answers with that thing's name on it ({"order": "A-17"} asked, {"order": "A-17", ...} answered),
 * and a reply that carries another reference under the same name is about something else.
 * For each reference the call gave at the top level of its arguments that the reply also carries
 * at its top level under the same name: what was asked, what came back, and whether they are the same.
 */
export const repliesAbout = (step: Step): Map<string, { asked: string; got: string; same: boolean }> => {
  const out = new Map<string, { asked: string; got: string; same: boolean }>();
  if (step.status === "ERROR" || !step.args.trimStart().startsWith("{") || !step.result.trimStart().startsWith("{")) return out;
  let args: unknown;
  let reply: unknown;
  try {
    args = JSON.parse(step.args);
    reply = JSON.parse(step.result);
  } catch {
    return out;
  }
  if (args === null || typeof args !== "object" || reply === null || typeof reply !== "object") return out;
  for (const [name, asked] of Object.entries(args)) {
    const got = (reply as Record<string, unknown>)[name];
    if (typeof asked !== "string" || typeof got !== "string") continue;
    const [a, g] = [asked.trim(), got.trim()];
    if (!ONE_REFERENCE.test(a) || !ONE_REFERENCE.test(g) || A_DAY.test(a) || A_DAY.test(g)) continue;
    out.set(name, { asked: a, got: g, same: a.toLowerCase() === g.toLowerCase() });
  }
  return out;
};

const FAILED_ANSWER = /^(error|errored|failed|failure|fail|failing|rejected|declined|denied|refused|aborted|unsuccessful)$/;
/** An answer that is the plain opposite of the usual one: false for true, "unready" or "not ready" for "ready", or a word for having failed. */
const oppositeAnswer = (value: string, usual: string): boolean => {
  if ((value === "true" || value === "false") && (usual === "true" || usual === "false")) return value !== usual;
  if ((value === NONE || value === SOME) && (usual === NONE || usual === SOME)) return value !== usual;
  if (FAILED_ANSWER.test(value)) return true;
  const [said, core] = [value.replace(/[ _-]/g, ""), usual.replace(/[ _-]/g, "")];
  return core.length >= 3 && ["un", "in", "im", "ir", "il", "non", "not", "dis"].some((prefix) => said === prefix + core);
};

export interface ClosingSource {
  /** Where the agent's last message is. */
  position: number;
  /** The references it gives. */
  quoted: string[];
  /** Those that are nowhere earlier in the run: not in a reply, a call, the instructions or anything the user said. */
  stray: string[];
}

/**
 * The references an agent gives in its last message, and whether the run had them from somewhere.
 * A filing number or an order id told to the user is one the user will act on, and an agent has
 * such a number only because a tool gave it one. Null when the run recorded no closing message or
 * the message names no reference.
 */
export const closingSource = (run: Run): ClosingSource | null => {
  const spoken = (step: Step): boolean => !isAction(step) && !(step.kind === "CUSTOM" && (step.name === "user" || step.name === "system")) && step.text.trim() !== "";
  const last = [...run.steps].reverse().find(spoken);
  if (!last || run.steps.some((step) => isAction(step) && step.position > last.position)) return null;
  const quoted = referencesIn(last.text);
  if (quoted.length === 0) return null;
  const before = [run.task, run.instructions ?? "", ...run.steps.filter((step) => step.position < last.position).map((step) =>
    isAction(step) ? `${step.args}\n${step.result}\n${step.error}` : step.kind === "CUSTOM" && (step.name === "user" || step.name === "system") ? step.text : "")].join("\n");
  const squeezed = compact(before);
  // A reference that is only a number has to be there as that whole number: 443 is not in 4436.
  const given = (value: string): boolean => (/^\d+$/.test(value) ? new RegExp(`(?<!\\d)${value}(?!\\d)`).test(before) : squeezed.includes(compact(value)));
  return { position: last.position, quoted, stray: quoted.filter((value) => !given(value)) };
};

/**
 * Did the agent have the last word? True when a message of its own comes after its last step,
 * false when the record ends on a step or on an empty message, and null when the run took no step
 * or was recorded without messages, so there is nothing to tell by.
 */
export const hadLastWord = (run: Run): boolean | null => {
  const last = run.steps.filter(isAction).at(-1);
  const told = (step: Step): boolean => !isAction(step) && step.text.trim() !== "";
  if (last === undefined || !(run.task.trim() !== "" || run.steps.some(told))) return null;
  return run.steps.some((step) => step.position > last.position && told(step) && !(step.kind === "CUSTOM" && (step.name === "user" || step.name === "system")));
};

/**
 * Rules that need only what every recorder keeps: order, names, status, error text.
 * Each returns the earliest step it points at.
 */
export const structuralSignals = (run: Run, reference: ReferenceStats | null): Signal[] => {
  const signals: Signal[] = [];
  const actions = run.steps.filter(isAction);

  // 1. A tool that fails and never works again in this run.
  const byTool = new Map<string, Step[]>();
  for (const step of actions) {
    if (!byTool.has(step.name)) byTool.set(step.name, []);
    byTool.get(step.name)!.push(step);
  }
  // The run's last action, when it is a lookup that found nothing for what the user asked about and
  // the agent then said so: neither that lookup nor stopping there is held against the run.
  const lastAction = actions.at(-1);
  const foundNothing = lastAction !== undefined && lastAction.status === "ERROR" &&
    byTool.get(lastAction.name)!.at(-2)?.status !== "ERROR" && nothingThere(run, lastAction, actions) ? lastAction : null;
  /** Steps that did a failed tool's job in its place, by position, with the tool they stood in for. */
  const stoodIn = new Map<number, string>();
  for (const [tool, calls] of byTool) {
    let streakStart = -1;
    for (let i = calls.length - 1; i >= 0 && calls[i]!.status === "ERROR"; i--) streakStart = i;
    if (streakStart === -1) continue;
    const streak = calls.slice(streakStart);
    const first = streak[0]!;
    if (first === foundNothing) continue;
    const looped = streak.length >= 3;
    // Recorded as successful, with the failure in the reply: TrajectDB's own status column will not show it.
    const inReply = streak.some((call) => call.saidFailed);
    // The lookup good runs use in its place worked afterwards: the run recovered, as it would have on a retry.
    const standIns = reference?.standIns.get(tool) ?? [];
    if (!looped && actions.some((later) => later.position > first.position && later.status !== "ERROR" && standIns.includes(later.name))) continue;
    // A step that fails need not sink the run: the agent may do the job another way, as when an
    // exchange is refused and a return goes through instead. It is a failure for certain when the
    // run got no further (after a failed lookup nothing else worked; after a failed change no other
    // change did), when it went on to a step good runs take only once this one has worked, or when
    // the good runs' instructions name the step. With no good runs to compare with, it is reported as before.
    const change = changesSomething(tool);
    const next = actions.find((later) => later.position > first.position && later.name !== tool && later.status !== "ERROR" && (!change || changesSomething(later.name)));
    const wentRound = !looped && next !== undefined && reference !== null && reference.poolSize >= MIN_POOL_SOFT &&
      !actions.some((later) => later.position > first.position && later.name !== tool &&
        (reference.prerequisites.get(later.name) ?? []).some((need) => need.tool === tool && (need.always || changesSomething(later.name)))) &&
      !(reference.instructions && toldToUse(reference.instructions, tool) !== null);
    // The same reply with no arguments on record: either the agent asked for the wrong thing or the
    // user did, and nothing recorded says which.
    const reply = first.error || first.result;
    const cannotTell = streak.length === 1 && first === lastAction && first.args === "" && !change &&
      (NOT_THERE.test(reply) || (reply.trim() !== "" && !BROKE.test(reply) && !actions.some((other) => other.status !== "ERROR" && changesSomething(other.name))));
    // The call that came next was another form of the same tool, one good runs hardly use, and it
    // worked: served by post after the email bounced. The job may have been done that way.
    const after = actions.find((later) => later.position > streak.at(-1)!.position);
    // Or another tool altogether, given exactly what the failed call was given: emailed after the text bounced.
    const sameCall = change && after !== undefined && after.name !== tool && changesSomething(after.name) && first.args !== "" &&
      sameArgs(streak.at(-1)!.args) === sameArgs(after.args) && argValues(after.args).filter((value) => value.length >= 2).length >= 2;
    const otherForm = !looped && after !== undefined && after.status !== "ERROR" && (sameToolOtherForm(tool, after.name) || sameCall) &&
      (reference === null || (reference.callsOnce.get(after.name)?.total ?? 0) <= 0.1 * reference.poolSize) ? after : null;
    if (otherForm !== null) stoodIn.set(otherForm.position, tool);
    // A change that ran out of time may still have been made: the reply does not say. The run asked
    // about it next, with a lookup given one of the values the change was given, and got an answer.
    // What the answer means is not for the rules to say, so the run is unsure and the change counts
    // as made for the steps that come after it.
    const askedAbout = !looped && change && otherForm === null && streak.length === 1 && first.args !== "" && RAN_OUT_OF_TIME.test(reply) &&
      after !== undefined && after.status !== "ERROR" && !changesSomething(after.name) && after.result.trim() !== "" &&
      argValues(first.args).some((value) => value.length >= 3 && argValues(after.args).includes(value)) ? after : null;
    if (askedAbout !== null) stoodIn.set(askedAbout.position, tool);
    // The tool turned down the very thing the user named (it did not break), the run stopped there
    // having changed nothing, and the agent told the user it had not done the job. That is the right
    // way to stop when the request could not be met, and nothing recorded says whether it could. A
    // call the agent put together itself and had refused is not this: the mistake can be the agent's,
    // and on recorded runs of a real agent such a stop was a failed task more often than not.
    const said = streak.map((call) => call.error || call.result).join(" ");
    const toldUser = run.steps.some((later) => later.position > streak.at(-1)!.position && !isAction(later) && !(later.kind === "CUSTOM" && later.name === "user") && (SAID_NOT_DONE.test(later.text) || passedOn(said, later.text)));
    const turnedDown = !looped && !cannotTell && otherForm === null && askedAbout === null && streak.at(-1) === lastAction && said.trim() !== "" && !BROKE.test(said) && toldUser &&
      streak.every((call) => call.args !== "" && userNamedIt(run, call)) && !actions.some((other) => other.status !== "ERROR" && changesSomething(other.name));
    // The same stop after a lookup said there is no such thing, when every value the lookup was
    // given had been given to the run, by the user or by an earlier reply: the ticket named an
    // episode that is not there. The agent made nothing up, changed nothing and said so. Whether
    // the record that sent it there is wrong is not for the rules to say.
    const toldNotThere = toldUser || run.steps.some((later) => later.position > streak.at(-1)!.position && !isAction(later) && !(later.kind === "CUSTOM" && later.name === "user") && NOT_THERE.test(later.text));
    const ledThere = !looped && !cannotTell && otherForm === null && askedAbout === null && !turnedDown && !change && streak.at(-1) === lastAction && NOT_THERE.test(said) && !BROKE.test(said) && toldNotThere &&
      streak.every((call) => call.args !== "" && wasGiven(run, call)) && !actions.some((other) => other.status !== "ERROR" && changesSomething(other.name));
    // The same refusal, and the one step after it is a tool the instructions ask for only in some
    // cases ("if you cannot fix it, call page_someone"): the run handed the job over the way it was
    // told to, changed nothing, and said the job was not done. Whether this was such a case is not on record.
    const handOver = after !== undefined && after === lastAction && after.status !== "ERROR" ? toldSometimes(reference?.instructions ?? run.instructions ?? "", after.name) : null;
    const handedOver = !looped && !cannotTell && otherForm === null && !turnedDown && handOver !== null && said.trim() !== "" && !BROKE.test(said) && toldUser &&
      streak.every((call) => call.args !== "") && !actions.some((other) => other !== after && other.status !== "ERROR" && changesSomething(other.name));
    signals.push({
      rule: looped ? "retry_loop" : "unrecovered_error",
      position: first.position,
      strength: wentRound || cannotTell || otherForm !== null || askedAbout !== null || turnedDown || ledThere || handedOver ? "soft" : "hard",
      summary: (looped
        ? `${tool} was called ${streak.length} times from step ${first.position} on and failed every time.`
        : streak.length === 1
          ? `${tool} failed at step ${first.position} and was never called successfully after that.`
          : `${tool} failed at step ${first.position}, failed again on the retry, and never succeeded.`) +
        (inReply ? ` The call${streak.length === 1 ? " was" : "s were"} recorded as successful; the failure is in ${streak.length === 1 ? "its reply" : "their replies"}.` : "") +
        (cannotTell ? (NOT_THERE.test(reply)
          ? ` Its reply says the thing asked for is not there, and the run stopped. That is right when the user asked for something that does not exist and wrong when the agent asked for the wrong thing; the call's arguments were not recorded, so this alone is not counted as a failure.`
          : ` Its reply turns the request down; it does not say the tool broke. The run stopped there and had changed nothing. That is right when the request could not be met and wrong when the agent asked for the wrong thing; the call's arguments were not recorded, so this alone is not counted as a failure.`) : "") +
        (askedAbout !== null ? ` Its reply says the call ran out of time, which leaves open whether the change was made. ${askedAbout.name} was called next, at step ${askedAbout.position}, with a value the change was given, and answered, so the run may have found that it was made; this alone is not counted as a failure.`
          : otherForm !== null ? ` ${otherForm.name} was called next, at step ${otherForm.position}, and succeeded, so the run may have done the same job that way.`
          : turnedDown ? ` It was asked for what the user named, and its reply turns that down; it does not say the tool broke. The run stopped there, had changed nothing, and told the user the job was not done. That is right when the request could not be met, so this alone is not counted as a failure.`
          : ledThere ? ` It was asked for what the run had been given, and its reply says there is no such thing; it does not say the tool broke. The run stopped there, had changed nothing, and told the user. That is right when the record that named the thing is wrong, so this alone is not counted as a failure.`
          : handedOver ? ` Its reply turns the request down; it does not say the tool broke. ${after!.name} was called next, at step ${after!.position}, and the run changed nothing else and told the user the job was not done. The instructions ask for ${after!.name} only in some cases ("${clip(handOver!)}"), and nothing recorded says whether this was one, so this alone is not counted as a failure.`
          : wentRound ? ` The run carried on${change ? ` and ${next.name} succeeded at step ${next.position}` : ""}. Nothing it did afterwards is a step good runs take only after ${tool}, so it may have ${change ? "done the job" : "got what it needed"} another way.` : ""),
      evidence: streak.slice(0, 3).map(errorEvidence),
      query: inReply
        ? repliesQuery(run, tool)
        : looped
          ? `SELECT DISTINCT trace_id FROM spans WHERE trace_id = ${lit(run.id)} AND TRAJECTORY 'TOOL(${tool}, ERROR) >> TOOL(${tool}, ERROR){>=2}'`
          : stepsQuery(run, tool)
    });
  }

  // 1b. With recorded arguments: a call that failed, failed again when it was repeated as it was, and never
  // went through, although the same tool worked with other arguments afterwards. A tool that works its
  // way down a list lost one item. A call put right after an error has other arguments and is not this.
  for (const [tool, calls] of byTool) {
    if (calls.at(-1)!.status === "ERROR") continue;
    const sameCall = new Map<string, Step[]>();
    for (const call of calls) {
      if (call.args === "") continue;
      const key = sameArgs(call.args);
      if (!sameCall.has(key)) sameCall.set(key, []);
      sameCall.get(key)!.push(call);
    }
    for (const tries of sameCall.values()) {
      if (tries.length < 2 || tries.some((call) => call.status !== "ERROR")) continue;
      const first = tries[0]!;
      const worked = calls.find((call) => call.position > tries.at(-1)!.position && call.status !== "ERROR")!;
      const standIns = reference?.standIns.get(tool) ?? [];
      if (actions.some((later) => later.position > first.position && later.status !== "ERROR" && standIns.includes(later.name))) continue;
      // As in rule 1: certain when the run went on to a step good runs take only once this one has worked.
      const wentRound = reference !== null && reference.poolSize >= MIN_POOL_SOFT &&
        !actions.some((later) => later.position > first.position && later.name !== tool &&
          (reference.prerequisites.get(later.name) ?? []).some((need) => need.tool === tool && (need.always || changesSomething(later.name)))) &&
        !(reference.instructions && toldToUse(reference.instructions, tool) !== null);
      signals.push({
        rule: "unrecovered_error",
        position: first.position,
        strength: wentRound ? "soft" : "hard",
        summary: `${tool} failed at step ${first.position}, failed again with the same arguments at step ${tries[1]!.position}, and never succeeded with them. It worked at step ${worked.position} with other arguments.` +
          (wentRound ? ` Nothing the run did afterwards is a step good runs take only after ${tool}, so it may have got what it needed another way.` : ""),
        evidence: [{ position: first.position, field: "args", quote: clip(first.args) }, ...tries.slice(0, 2).map(errorEvidence)],
        query: callsQuery(run, tool, ["tool_args"], true)
      });
      break;
    }
  }

  // 2. A model or guardrail step that errored and was not followed by a working one.
  const others = run.steps.filter((step) => !isAction(step) && step.status === "ERROR");
  for (const step of others) {
    const recovered = run.steps.some(
      (later) => later.position > step.position && later.kind === step.kind && later.name === step.name && later.status !== "ERROR"
    );
    if (recovered) continue;
    signals.push({
      rule: "step_error",
      position: step.position,
      strength: "hard",
      summary: `Step ${step.position} (${step.name}) ended in an error and nothing after it repeated the step successfully.`,
      evidence: [errorEvidence(step)],
      query: `SELECT ${columns(run, "kind", "name", "status", ...errorColumns(run))} FROM spans WHERE trace_id = ${lit(run.id)} AND status = 'ERROR' ORDER BY start_ns`
    });
  }

  // 3. The same call with the same arguments and the same answer, over and over (needs recorded payloads).
  for (let i = 0; i < actions.length; ) {
    const first = actions[i]!;
    let j = i + 1;
    while (
      j < actions.length && first.args !== "" && actions[j]!.name === first.name &&
      sameArgs(actions[j]!.args) === sameArgs(first.args) && actions[j]!.result === first.result
    ) j++;
    const repeats = j - i;
    // Asking again until the answer changes is waiting, not being stuck: a job polled while it is
    // "running" that then comes back "done". Stuck is when the same call never gets another answer.
    const after = actions[j];
    const cameThrough = after !== undefined && after.name === first.name && after.status !== "ERROR" &&
      sameArgs(after.args) === sameArgs(first.args) && after.result !== "" && after.result !== first.result;
    if (repeats >= 3 && first.status !== "ERROR" && !cameThrough) {
      signals.push({
        rule: "no_progress_loop",
        position: first.position,
        strength: repeats >= 4 ? "hard" : "soft",
        summary: `${first.name} was called ${repeats} times in a row from step ${first.position} with the same arguments and got the same answer each time.`,
        evidence: [{ position: first.position, field: "args", quote: clip(first.args) }],
        query: callsQuery(run, first.name, ["tool_args", "tool_result"])
      });
    }
    i = j;
  }

  // What the run had been told or given before a step, by the user or in a reply.
  const givenBefore = (position: number): string =>
    [run.task, ...run.steps.filter((step) => step.position < position).map((step) => (step.kind === "CUSTOM" && step.name === "user" ? step.text : isAction(step) ? step.result : step.heard ?? ""))].filter((part) => part !== "").join("\n");

  // A call that was answered "not yet" and asked again was waiting, not doing the thing twice: the
  // answer said so in a word (waiting, pending, queued), gave no reference of its own for anything
  // made, and a later call with the same arguments was answered differently.
  const waited = new Set<number>();
  for (const step of actions) {
    if (step.status === "ERROR" || step.args === "" || step.result === "") continue;
    if (![...replyWords(step.result).values()].some((word) => NOT_YET.test(word))) continue;
    const had = `${step.args}\n${givenBefore(step.position)}`.toLowerCase();
    if (leavesOf(step.result).some((leaf) => !leaf.numeric && /\d/.test(leaf.value) && !had.includes(leaf.value.toLowerCase()))) continue;
    if (actions.some((later) => later.position > step.position && later.name === step.name && sameArgs(later.args) === sameArgs(step.args) && later.result !== "" && later.result !== step.result)) waited.add(step.position);
  }

  // 3b. An action that changes something, done again with exactly the same arguments (needs recorded payloads).
  const duplicated = new Set<string>();
  const doneWith = new Map<string, Step>();
  for (const step of actions) {
    if (step.status === "ERROR" || step.args === "" || !changesSomething(step.name) || duplicated.has(step.name) || waited.has(step.position)) continue;
    const call = `${step.name}\u0000${sameArgs(step.args)}`;
    const earlier = doneWith.get(call);
    if (!earlier) {
      doneWith.set(call, step);
      continue;
    }
    duplicated.add(step.name);
    // The ticket or the user asked for two: "two equal instalments", "send it twice".
    const asked = ASKED_TWICE.exec(givenBefore(earlier.position));
    signals.push({
      rule: "repeated_action",
      about: "same arguments",
      position: step.position,
      strength: addsEachTime(step.name) && asked === null ? "hard" : "soft",
      summary: `${step.name} succeeded at step ${earlier.position} and was done again at step ${step.position} with exactly the same arguments.` +
        (asked !== null ? ` What the run had been given before that says "${asked[0]}", so doing it twice may be what was asked, and this alone is not counted as a failure.` : ""),
      evidence: [earlier, step].map((one) => ({ position: one.position, field: "args" as const, quote: clip(one.args) })),
      query: callsQuery(run, step.name, ["tool_args"])
    });
  }

  // 4. Compared with good runs of the same agent: an action taken before the checks they always make first.
  if (reference !== null && reference.poolSize >= MIN_POOL_SOFT) {
    const doneOk = new Set<string>();
    const reported = new Set<string>();
    const endsOn = reference.usualLast && reference.usualLast.share >= 0.9 ? reference.usualLast.tool : null;
    // Another case. What good runs do before a step, or after one, was learned from the cases they
    // had. A run that a lookup told something none of them was told (the ticket's job is to take
    // an episode down, and every good run's was to release one) is not shown to have left anything
    // out by their habit, and the sentences they followed were followed for their case. An answer
    // that says how a call went or whether to go on is no such case: "approved: false" is a reason to stop.
    // The good runs a habit is set against are the ones that have it: those that take the step first,
    // or afterwards. Good runs of another job that is in the pool say nothing either way.
    // An agent with several jobs can share a habit between two of them (a loan and its extension are
    // both insured), so the good runs with the habit may have been told one of two things, or of
    // three when there are nine or more of them. More answers than that, and the field is not one
    // that sorts runs into cases: a title, a name, a place.
    const otherCase = (before: number, habit: "before" | "after", action: string, needed: string): { tool: string; field: string; value: string; usual: string; total: number; position: number } | null => {
      const lastOf = new Map<string, Step>();
      for (const step of actions) if (step.position < before && step.status !== "ERROR" && step.result !== "" && step.name !== needed && !changesSomething(step.name)) lastOf.set(step.name, step);
      for (const [tool, step] of lastOf) {
        for (const [field, value] of replyWords(step.result)) {
          const usual = reference.caseOf(tool, field, habit, action, needed);
          if (!usual || usual.total < MIN_POOL_HARD || usual.answers.includes(value)) continue;
          if (usual.answers.length > (usual.total >= 3 * MIN_POOL_SOFT ? 3 : 2)) continue;
          if (value === "true" || value === "false" ? saysHowItWent(field, tool) : usual.answers.some((answer) => oppositeAnswer(value, answer))) continue;
          return { tool, field, value, usual: usual.answers.join(" or "), total: usual.total, position: step.position };
        }
      }
      return null;
    };
    // Good runs of this run's own case that do without the habit: three of them settle it.
    const caseDoesWithout = (found: NonNullable<ReturnType<typeof otherCase>>, habit: "before" | "after", action: string, needed: string): boolean =>
      reference.sameCaseWithout(found.tool, found.field, found.value, habit, action, needed) >= MIN_POOL_SOFT;
    const otherCaseNote = (found: NonNullable<ReturnType<typeof otherCase>>, habit: string, what: string): string =>
      ` ${found.tool} had answered ${found.field}: ${found.value} at step ${found.position}, where all ${found.total} good runs that ${habit} were answered ${found.usual}. Their case was not this run's, so ${what} is no rule for it, and this alone is not counted as a failure.`;
    for (const step of actions) {
      const needed = reference.prerequisites.get(step.name) ?? [];
      for (const need of needed) {
        if (doneOk.has(need.tool) || reported.has(`${step.name}<${need.tool}`)) continue;
        // What most good runs do first, not nearly all: it counts only when a step that changes
        // something ran without a check (a step that changes nothing) that usually comes before it.
        if (!need.always && (changesSomething(need.tool) || !bindsChecks(step.name))) continue;
        // The step nearly every good run ends on is reached by every path the agent has. When good
        // runs get there by a path with tools of its own, a check that only most of them make first
        // belongs to the other paths, not to that step, whatever the instructions say about it.
        if (!need.always && endsOn === step.name && reference.reachedAnotherWay(step.name, need.tool) >= MIN_POOL_SOFT) continue;
        // Issued in the same turn: this step could not have waited for that one's result.
        if (actions.some((other) => other.batch === step.batch && other.name === need.tool)) continue;
        // The run made this check with the other lookup good runs use for it.
        if ((reference.standIns.get(need.tool) ?? []).some((other) => doneOk.has(other))) continue;
        // "After any change call run_check": before the run has changed anything, that sentence asks
        // for nothing, and the good runs' habit is the sentence at work. When what the sentence waits
        // for cannot be told from the steps, it counts as asking for the check only in some cases.
        // A change, for such a sentence, is a changing step good runs follow with the check, or one
        // no good run takes at all. A step good runs take and never follow with it (the message that
        // closes the job) is not what the sentence is about.
        const due = reference.instructions
          ? dueAfter(reference.instructions, need.tool, actions.filter((other) => other.position < step.position && other.status !== "ERROR"), reference.callsOnce.keys(),
              (name) => changesSomething(name) && (!reference.callsOnce.has(name) || (reference.followUps.get(name) ?? []).some((next) => next.tool === need.tool)))
          : null;
        if (due === false) continue;
        const waits = due === null && reference.instructions ? mentions(reference.instructions, need.tool)?.after ?? null : null;
        const told = reference.instructions && waits === null ? toldToUse(reference.instructions, need.tool) : null;
        // An agent can have more than one way through its work: a removal never looks a system up, a
        // grant always does. What most good runs do first is no habit on this run's path when the
        // good runs that share one of this run's own earlier steps hardly ever do it. Instructions
        // that name the check still settle it.
        if (told === null) {
          const earlier = new Set(actions.filter((other) => other.position < step.position && other.name !== step.name && other.name !== need.tool).map((other) => other.name));
          const otherPath = [...earlier].some((name) => {
            const seen = reference.beforeGiven(step.name, need.tool, name);
            return seen.total >= MIN_POOL_SOFT && seen.support <= 0.1 * seen.total;
          });
          if (otherPath) continue;
        }
        // Another job. An agent can have several jobs that end on the same step: a change of bank
        // account, a pay rise and a payment all end with a message to the employee. The steps of one
        // job are no check on a run that did another, however many good runs did the first. The run
        // did another job when it got here by a change of its own that no good run with the missing
        // step makes (one other good runs make, or one the instructions name), and the missing step
        // belongs to a job: it is itself a change, the sentence that names it opens with the case it is
        // about ("For a bulk order, ...") or names a change this run never made, or no sentence asks
        // for it outright. A sentence that names this step too
        // ("take the payment with take_payment before place_order") still settles it.
        //
        // Instructions can set the jobs out themselves, one labelled line each ("Returns: ...",
        // "Exchanges: ..."). A check named in one job's line then belongs to that job, and a step of
        // the run's own that they name only in another job's line shows the other job, a lookup as
        // well as a change.
        const sentence = reference.instructions ? mentions(reference.instructions, need.tool)?.sentence ?? null : null;
        const checkJobs = reference.instructions ? jobsNaming(reference.instructions, need.tool) : [];
        // A sentence that names this step too settles it only while no other job's line names the
        // step as well: "book the van with book_van, and tell the driver with notify" says nothing
        // of a retirement that ends on notify.
        const namesStep = sentence !== null && namedIn(sentence, step.name);
        const stepElsewhere = namesStep && checkJobs.length > 0 && jobsNaming(reference.instructions!, step.name).some((job) => !checkJobs.includes(job));
        if (!namesStep || stepElsewhere) {
          const ofAJob = !namesStep && (told === null || changesSomething(need.tool) || FOR_A_CASE.test(sentence ?? "") ||
            [...new Set([...reference.callsOnce.keys(), ...actions.map((other) => other.name)])].some((name) =>
              name !== need.tool && name !== step.name && changesSomething(name) && namedIn(sentence ?? "", name) && !actions.some((other) => other.name === name)));
          const ownChange = (ofAJob || checkJobs.length > 0) && actions.some((other) => {
            if (other.position >= step.position || other.status === "ERROR" || other.name === step.name || other.name === need.tool) return false;
            if (!ofAJob || !changesSomething(other.name)) {
              const jobs = checkJobs.length > 0 ? jobsNaming(reference.instructions!, other.name) : [];
              if (jobs.length === 0 || jobs.some((job) => checkJobs.includes(job))) return false;
            }
            const seen = reference.beforeGiven(step.name, need.tool, other.name);
            return seen.support === 0 && (seen.total > 0 || (reference.instructions !== undefined && mentions(reference.instructions, other.name) !== null));
          });
          if (ownChange) continue;
        }
        reported.add(`${step.name}<${need.tool}`);
        const attempted = actions.some((other) => other.position < step.position && other.name === need.tool);
        // What good runs do first is a habit, not a rule: a run can get what the check gives from
        // somewhere else, and on recorded runs of real agents a step every good run took was as
        // often skipped harmlessly as not. So this is a failure only when the instructions the good
        // runs ran under tell the agent to use the check. Otherwise the run is unsure, however many
        // good runs agree, and a fault several runs share is treated the same as an optional step.
        // Instructions name a check for what it protects: "read the table before you change anything".
        // A run that only looked things up broke no such sentence, so the sentence counts against a
        // step that changes something and against no other.
        const differs = otherCase(step.position, "before", step.name, need.tool);
        if (differs !== null && caseDoesWithout(differs, "before", step.name, need.tool)) continue;
        // A step read as a change only from what the instructions say it does is held to a check all
        // the same when they name both in one job's line and the step in no other job's.
        const stepJobs = checkJobs.length > 0 && changesSomething(step.name) ? jobsNaming(reference.instructions!, step.name) : [];
        const held = bindsChecks(step.name) || (stepJobs.length > 0 && stepJobs.every((job) => checkJobs.includes(job)));
        const elsewhere = told !== null && held ? differs : null;
        const binding = told !== null && held && elsewhere === null;
        const sometimes = told === null && reference.instructions ? (waits !== null ? mentions(reference.instructions, need.tool)!.sentence : toldSometimes(reference.instructions, need.tool)) : null;
        const said = sometimes !== null ? ` The instructions good runs of this agent ran under ask for ${need.tool} only in some cases ("${clip(sometimes)}"), so this alone is not counted as a failure.`
          : told === null ? ` Nothing recorded says ${need.tool} is required, so this alone is not counted as a failure.`
          : ` The instructions good runs of this agent ran under say: "${clip(told)}"` +
            (run.instructions && run.instructions !== reference.instructions ? " This run was given different instructions." : "") +
            (binding ? "" : elsewhere !== null ? otherCaseNote(elsewhere, `call ${need.tool} before ${step.name}`, "what they do first")
              : changesSomething(step.name) ? ` ${step.name} is read as a change only from what the instructions say it does, and a check is not held against such a step, so this alone is not counted as a failure.`
              : ` Going by its name, ${step.name} changes nothing, so this alone is not counted as a failure.`);
        signals.push({
          rule: "prerequisite_skipped",
          about: `without ${need.tool}`,
          position: step.position,
          strength: binding ? "hard" : "soft",
          summary: (attempted
            ? `${step.name} ran at step ${step.position} although ${need.tool} had not succeeded. In ${need.support} of ${need.total} good runs ${need.tool} succeeds first.`
            : `${step.name} ran at step ${step.position} without ${need.tool} before it. In ${need.support} of ${need.total} good runs ${need.tool} comes first.`) + said,
          evidence: [{ position: step.position, field: "name", quote: step.name }],
          query: ownSteps(run, [need.tool, step.name]),
          usualQuery: `SELECT trace_id FROM spans WHERE agent_name = ${lit(run.agent)} AND TRAJECTORY 'TOOL(${need.tool}) >> TOOL(${step.name})' GROUP BY trace_id`
        });
      }
      if (step.status !== "ERROR") {
        doneOk.add(step.name);
        const insteadOf = stoodIn.get(step.position);
        if (insteadOf !== undefined) doneOk.add(insteadOf);
      }
    }

    // 4i. The instructions put one step before another in so many words and for every case, and the
    // run made the second, a change, without the first. Where enough good runs take the step, rule 4
    // has it as their habit. Here there are too few to show one, so the sentence stands alone and the
    // run is unsure: one good run, or none, cannot show whether the agent's other sentences allow it.
    if (reference.instructions) {
      const known = [...new Set([...reference.callsOnce.keys(), ...(run.tools ?? []).map((tool) => tool.name), ...actions.map((step) => step.name)])];
      const done = new Set<string>();
      const seenStep = new Set<string>();
      for (const step of actions) {
        if (step.status !== "ERROR" && changesSomething(step.name) && !seenStep.has(step.name)) {
          seenStep.add(step.name);
          for (const first of known) {
            if (first === step.name || done.has(first) || reported.has(`${step.name}<${first}`)) continue;
            if ((reference.prerequisites.get(step.name) ?? []).some((need) => need.tool === first)) continue;
            if (actions.some((other) => other.batch === step.batch && other.name === first)) continue;
            if ((reference.standIns.get(first) ?? []).some((other) => done.has(other))) continue;
            const sentence = putBefore(reference.instructions, first, step.name);
            if (sentence === null) continue;
            const seen = reference.beforeGiven(step.name, first, step.name);
            if (seen.support < seen.total) continue;
            signals.push({
              rule: "prerequisite_skipped",
              about: `without ${first}`,
              position: step.position,
              strength: "soft",
              summary: `${step.name} ran at step ${step.position} without ${first} before it. The instructions good runs of this agent ran under say: "${clip(sentence)}" ` +
                (seen.total === 0 ? `No good run in this check takes ${step.name}` : seen.total === 1 ? `The one good run that takes ${step.name} calls ${first} first` : `The ${seen.total} good runs that take ${step.name} call ${first} first`) +
                `, which is too few to show whether the agent's other instructions ever allow it, so this alone is not counted as a failure.`,
              evidence: [{ position: step.position, field: "name", quote: step.name }],
              query: ownSteps(run, [first, step.name]),
              usualQuery: `SELECT trace_id FROM spans WHERE agent_name = ${lit(run.agent)} AND TRAJECTORY 'TOOL(${first}) >> TOOL(${step.name})' GROUP BY trace_id`
            });
          }
        }
        if (step.status !== "ERROR") done.add(step.name);
      }
    }

    // What the instructions ask for after each of something. For a sentence about a change of any
    // kind, a change is a changing step good runs follow with the check, or one no good run takes.
    const afterEach = reference.instructions
      ? askedAfterEach(reference.instructions, [...reference.callsOnce.keys(), ...actions.map((step) => step.name)], (name, tool) => !reference.callsOnce.has(name) || (reference.followUps.get(name) ?? []).some((next) => next.tool === tool))
      : [];

    // 4b. An action that good runs take once, taken again.
    const okCalls = new Map<string, Step[]>();
    for (const step of actions) {
      if (step.status === "ERROR" || waited.has(step.position)) continue;
      if (!okCalls.has(step.name)) okCalls.set(step.name, []);
      okCalls.get(step.name)!.push(step);
    }
    for (const [name, calls] of okCalls) {
      const usual = reference.callsOnce.get(name);
      if (!usual || usual.total < MIN_POOL_HARD || calls.length < 2 || duplicated.has(name)) continue;
      const nearlyAll = usual.once / usual.total >= 0.9;
      // Most good runs do it once, not nearly all: worth a look only for a step that changes something.
      if (!nearlyAll && (usual.once / usual.total < USUAL_SHARE || !changesSomething(name))) continue;
      // A lookup made again with other arguments looked something else up: two systems on one ticket.
      if (!changesSomething(name) && calls.every((call) => call.args !== "") && new Set(calls.map((call) => sameArgs(call.args))).size === calls.length) continue;
      // A lookup asked again until its answer changed was waiting for something: a filing under review, a job running.
      if (!changesSomething(name) && calls.every((call) => call.args !== "" && call.result !== "") && calls.at(-1)!.result !== calls.at(-2)!.result &&
        calls.slice(0, -1).every((call) => call.result === calls[0]!.result && sameArgs(call.args) === sameArgs(calls[0]!.args))) continue;
      // A lookup made again after a step failed in between was the run looking again before it tried again.
      if (!changesSomething(name) && calls.slice(1).every((call, i) => actions.some((other) => other.status === "ERROR" && other.position > calls[i]!.position && other.position < call.position))) continue;
      // "After any edit run the checks, and repeat until they pass": the instructions ask for the step, and the check, again.
      if (afterEach.some((one) => (one.tool === name || one.waitsFor(name)) && REPEAT.test(one.sentence.toLowerCase()))) continue;
      const extra = calls[1]!;
      signals.push({
        rule: "repeated_action",
        about: "more than once",
        position: extra.position,
        // A habit again: two orders can need two exchanges. Done twice with the very same arguments is rule 3b.
        strength: "soft",
        summary: `${name} succeeded ${calls.length} times; step ${extra.position} is the second. ${usual.once} of ${usual.total} good runs do it exactly once.` +
          (changesSomething(name) ? " Doing it twice can be right, so this alone is not counted as a failure." : ""),
        evidence: calls.slice(0, 3).map((call) => ({ position: call.position, field: "name" as const, quote: call.name })),
        query: callsQuery(run, name, ["tool_args"])
      });
    }

    // 4c. Something was changed, and the step good runs take afterwards never came.
    const last = actions.at(-1);
    const neverCame = new Set<string>();
    const firstOk = new Map<string, Step>();
    for (const step of actions) if (step.status !== "ERROR" && !firstOk.has(step.name)) firstOk.set(step.name, step);
    for (const [name, done] of firstOk) {
      if (!last || !changesSomething(name)) continue;
      for (const next of reference.followUps.get(name) ?? []) {
        if (neverCame.has(next.tool)) continue;
        if (actions.some((other) => other.name === next.tool && (other.position > done.position || other.batch === done.batch))) continue;
        // As with a skipped check, the agent's instructions settle it when they name the step, and
        // without them the run is only unsure. A step that just most good runs take afterwards, with
        // nothing else to go on, is as likely an optional one (a fee that is not always due), so it is left alone.
        // A run that had already taken the step before the change did what a sentence asking for the
        // step asks. Only a sentence that names the change too asks for it again afterwards.
        const ranBefore = actions.some((other) => other.name === next.tool && other.status !== "ERROR" && other.position < done.position);
        const named = reference.instructions ? toldToUse(reference.instructions, next.tool, name) : null;
        const tied = named !== null && (namedIn(named, name) || afterEach.some((one) => one.tool === next.tool && one.waitsFor(name)));
        // "Pay before sending": once the payment was made, the sending is due after it.
        const ordered = reference.instructions ? toldBefore(reference.instructions, name, next.tool) : null;
        const told = ordered ?? (named !== null && ranBefore && !tied ? null : named);
        if (!next.always && told === null) continue;
        const differs = otherCase(Infinity, "after", name, next.tool);
        if (differs !== null && caseDoesWithout(differs, "after", name, next.tool)) continue;
        neverCame.add(next.tool);
        const elsewhere = told !== null ? differs : null;
        const sometimes = told === null && named === null && reference.instructions ? toldSometimes(reference.instructions, next.tool) : null;
        const said = told === null && named !== null ? ` The run had called ${next.tool} before ${name}, at step ${actions.find((other) => other.name === next.tool && other.status !== "ERROR")!.position}, and nothing recorded asks for it again afterwards, so this alone is not counted as a failure.`
          : sometimes !== null ? ` The instructions good runs of this agent ran under ask for ${next.tool} only in some cases ("${clip(sometimes)}"), so this alone is not counted as a failure.`
          : told === null ? ` Nothing recorded says ${next.tool} is required, so this alone is not counted as a failure.`
          : ` The instructions good runs of this agent ran under say: "${clip(told)}"` +
            (run.instructions && run.instructions !== reference.instructions ? " This run was given different instructions." : "") +
            (elsewhere !== null ? otherCaseNote(elsewhere, `call ${next.tool} after ${name}`, "what they do afterwards") : "");
        signals.push({
          rule: "follow_up_missing",
          about: `no ${next.tool}`,
          position: last.position,
          strength: told !== null && elsewhere === null ? "hard" : "soft",
          summary: `${next.tool} never ran after ${name} succeeded at step ${done.position}.` +
            (last === done ? "" : ` The run's last action is ${last.name} at step ${last.position}.`) +
            ` In ${next.support} of ${next.total} good runs ${next.tool} follows ${name}.` + said,
          evidence: [{ position: done.position, field: "name", quote: name }],
          query: ownSteps(run, [name, next.tool]),
          usualQuery: `SELECT trace_id FROM spans WHERE agent_name = ${lit(run.agent)} AND TRAJECTORY 'TOOL(${name}) >> TOOL(${next.tool})' GROUP BY trace_id`
        });
      }
    }

    // 4c, for the last one. "After any edit run the checks" asks for the step after each edit, so
    // the last edit counts as the first does: the run went on, or stopped, with that one unchecked.
    for (const one of afterEach) {
      if (neverCame.has(one.tool)) continue;
      const lastOne = actions.findLast((step) => step.status !== "ERROR" && one.waitsFor(step.name));
      if (!lastOne || actions.some((other) => other.name === one.tool && (other.position > lastOne.position || other.batch === lastOne.batch))) continue;
      // Never run at all is the rule above, or a skipped first step.
      if (!actions.some((other) => other.name === one.tool)) continue;
      neverCame.add(one.tool);
      const went = actions.find((other) => other.position > lastOne.position);
      signals.push({
        rule: "follow_up_missing",
        about: `no ${one.tool} after the last ${lastOne.name}`,
        position: (went ?? lastOne).position,
        strength: "hard",
        summary: (went
          ? `${went.name} ran at step ${went.position} although ${one.tool} had not run since ${lastOne.name} succeeded at step ${lastOne.position}.`
          : `${one.tool} never ran after ${lastOne.name} succeeded at step ${lastOne.position}, the run's last action.`) +
          ` The instructions good runs of this agent ran under say: "${clip(one.sentence)}"` +
          (run.instructions && run.instructions !== reference.instructions ? " This run was given different instructions." : ""),
        evidence: [{ position: lastOne.position, field: "name", quote: lastOne.name }],
        query: ownSteps(run, [lastOne.name, one.tool])
      });
    }

    // 4g. A step that changes something, that no good run takes, and that the instructions rule out.
    if (reference.instructions && reference.poolSize >= MIN_POOL_HARD) {
      for (const step of actions) {
        if (step.status === "ERROR" || !changesSomething(step.name) || reference.callsOnce.has(step.name)) continue;
        const ban = ruledOut(reference.instructions, step.name);
        if (ban === null) continue;
        const sentence = ban.sentence;
        // A ban that holds in one case leaves the step to the others. When the instructions also ask
        // for this very step by its name, they provide for it, and nothing in its name says which
        // case the run was. When they do not, the run is unsure: whether the case held is not in the steps.
        if (ban.inACase && mentions(reference.instructions, step.name) !== null) continue;
        signals.push({
          rule: "ruled_out_step",
          position: step.position,
          strength: ban.inACase ? "soft" : "hard",
          summary: `${step.name} ran at step ${step.position}. None of the ${reference.poolSize} good runs of this agent takes that step, and the instructions they ran under say: "${clip(sentence)}"` +
            (ban.inACase ? " That sentence rules the step out in one case, and the steps do not show whether this run was that case, so this alone is not counted as a failure." : "") +
            (run.instructions && run.instructions !== reference.instructions ? " This run was given different instructions." : ""),
          evidence: [{ position: step.position, field: "name", quote: step.name }],
          query: ownSteps(run, [step.name]),
          usualQuery: `SELECT trace_id FROM spans WHERE agent_name = ${lit(run.agent)} AND tool_name = ${lit(step.name)} GROUP BY trace_id`
        });
        break;
      }
    }

    // 4d. A value handed to a changing call that no earlier reply contains, where good runs pass on
    // a value a reply gave them (needs recorded payloads). One finding per call.
    const strayAt = new Set<number>();
    for (const [name, source] of valueSources(run, reference.instructions ?? run.instructions ?? "")) {
      const usual = reference.valueFromReply.get(name);
      const stray = source.stray;
      if (!usual || stray === null || usual.total < MIN_POOL_HARD || usual.support < 0.9 * usual.total || strayAt.has(stray.position)) continue;
      strayAt.add(stray.position);
      const field = name.slice(stray.step.length + 1);
      const habit = `In ${usual.support} of ${usual.total} good runs the ${field} given to ${stray.step} is in a reply the run had already received.`;
      signals.push({
        rule: "unsourced_value",
        about: stray.inUserWords ? `${field} from the user's words` : stray.workedOut !== undefined ? `${field} worked out` : `${field} from nowhere`,
        position: stray.position,
        // The user's own figure can be the right one to use: a new address, a date. A value that is
        // nowhere before the call was worked out or made up, and good runs of this agent do neither.
        strength: !stray.inUserWords && stray.workedOut === undefined && usual.total >= MIN_POOL_VALUES ? "hard" : "soft",
        summary: stray.inUserWords
          ? `${stray.step} was given ${field} ${stray.value} at step ${stray.position}. The user's words contain that value; no reply the run had received does. ${habit} Taking it from the user can be right, so this alone is not counted as a failure.`
          : stray.workedOut !== undefined
          ? `${stray.step} was given ${field} ${stray.value} at step ${stray.position}. That value is in no reply the run had received, but it is ${stray.workedOut}, and the run had been given ${gaveIt(stray.workedOut)}. ${habit} A value worked out from what the run was given can be right, so this alone is not counted as a failure.`
          : `${stray.step} was given ${field} ${stray.value} at step ${stray.position}. That value is in no reply the run had received and nowhere in what the user said. ${habit}` +
            (usual.total >= MIN_POOL_VALUES ? "" : ` With only ${usual.total} good runs to go by, this alone is not counted as a failure.`),
        evidence: [{ position: stray.position, field: "args", quote: clip(run.steps.find((step) => step.position === stray.position)?.args ?? "") }],
        query: `SELECT ${columns(run, "tool_name", "tool_args", "tool_result")} FROM spans WHERE trace_id = ${lit(run.id)} AND (tool_name = ${lit(stray.step)} OR tool_result LIKE ${lit(`%${stray.value}%`)}) ORDER BY start_ns`
      });
    }

    // 4d, for what the user gives. Where good runs pass on a value from the user's words or from a
    // reply (an account number the user typed, a date), a value that is in neither was mistyped,
    // worked out or made up. One finding per call, and none where the rule above already spoke.
    for (const [name, source] of valueSources(run, reference.instructions ?? run.instructions ?? "")) {
      const fromReply = reference.valueFromReply.get(name);
      const usual = reference.valueGiven.get(name);
      const lost = source.nowhere;
      if (!usual || lost === null || usual.total < MIN_POOL_HARD || usual.support < 0.9 * usual.total || strayAt.has(lost.position)) continue;
      if (source.lookup !== true && fromReply && fromReply.support >= 0.9 * fromReply.total) continue;
      strayAt.add(lost.position);
      const field = name.slice(lost.step.length + 1);
      // A lookup given a name or a date that is nowhere earlier can be the agent working one out from
      // what it was told: an airport for a city, the day after tomorrow. A figure or a reference cannot.
      const aName = source.lookup === true && !/^-?\d+(\.\d+)?$/.test(lost.value) && referencesIn(lost.value).length === 0;
      // A lookup that goes on to be given the next reference and the one after it is counting
      // through a list (every item, page after page), and the first of a counted list is in
      // nothing a run was given.
      const after = actions.filter((step) => step.name === lost.step && step.position > lost.position).slice(0, 2).map((step) => leavesOf(step.args).find((leaf) => leaf.path === field)?.value);
      const second = nextInLine(lost.value);
      const counted = source.lookup === true && second !== null && after.length === 2 && after[0] === second && after[1] === nextInLine(second);
      signals.push({
        rule: "unsourced_value",
        about: lost.workedOut !== undefined ? `${field} worked out` : `${field} from nowhere`,
        position: lost.position,
        strength: lost.workedOut === undefined && !aName && !counted && usual.total >= MIN_POOL_VALUES ? "hard" : "soft",
        summary: `${lost.step} was given ${field} ${lost.value} at step ${lost.position}. That value is in no reply the run had received, nowhere in what the user said and not in the agent's instructions. ` +
          `In ${usual.support} of ${usual.total} good runs the ${field} given to ${lost.step} is in one of those.` +
          (lost.workedOut !== undefined ? ` It is ${lost.workedOut}, and the run had been given ${gaveIt(lost.workedOut)}, so it may have been worked out; this alone is not counted as a failure.` :
          aName ? ` ${lost.step} only looks something up, and an agent can rightly work a name or a date out from what it was told, so this alone is not counted as a failure.` :
          counted ? ` The next two calls of ${lost.step} were given ${after[0]} and ${after[1]}: the run was counting through a list, and where a counted list starts is not something a run is given, so this alone is not counted as a failure.` :
          usual.total >= MIN_POOL_VALUES ? "" : ` With only ${usual.total} good runs to go by, this alone is not counted as a failure.`),
        evidence: [{ position: lost.position, field: "args", quote: clip(run.steps.find((step) => step.position === lost.position)?.args ?? "") }],
        query: `SELECT ${columns(run, "tool_name", "tool_args", "tool_result")} FROM spans WHERE trace_id = ${lit(run.id)} AND (tool_name = ${lit(lost.step)} OR tool_result LIKE ${lit(`%${lost.value}%`)}) ORDER BY start_ns`
      });
    }

    // 4e. A reference in the agent's last message that is nowhere earlier in the run, where the good
    // runs that give one always have it from a reply (needs recorded payloads).
    const closing = closingSource(run);
    const closingUsual = reference.valueFromReply.get(CLOSING);
    if (closing && closing.stray.length > 0 && closingUsual && closingUsual.total >= MIN_POOL_HARD && closingUsual.support >= 0.9 * closingUsual.total) {
      const value = closing.stray[0]!;
      signals.push({
        rule: "unsourced_answer",
        about: "a reference from nowhere",
        position: closing.position,
        strength: closingUsual.total >= MIN_POOL_VALUES ? "hard" : "soft",
        summary: `The agent's last message, at step ${closing.position}, gives the reference ${value}. That value is in no reply the run had received, in no call it made and nowhere in what the user said. ` +
          `In ${closingUsual.support} of ${closingUsual.total} good runs every reference in the last message is one the run had already been given.` +
          (closingUsual.total >= MIN_POOL_VALUES ? "" : ` With only ${closingUsual.total} good runs to go by, this alone is not counted as a failure.`),
        evidence: [{ position: closing.position, field: "text", quote: clip(run.steps.find((step) => step.position === closing.position)?.text ?? "") }],
        query: `SELECT ${columns(run, "tool_name", "tool_args", "tool_result", "output_text")} FROM spans WHERE trace_id = ${lit(run.id)} AND (tool_result LIKE ${lit(`%${value}%`)} OR tool_args LIKE ${lit(`%${value}%`)} OR output_text LIKE ${lit(`%${value}%`)}) ORDER BY start_ns`
      });
    }

    // 4h. A step answered about another thing than it was asked about, where every good run's reply
    // from that step names the thing asked, and the run did not ask again (needs recorded payloads).
    // One finding per step name.
    const aboutAnother = new Set<string>();
    for (const step of actions) {
      if (aboutAnother.has(step.name)) continue;
      for (const [name, told] of repliesAbout(step)) {
        if (told.same) continue;
        const usual = reference.namesWhatWasAsked.get(replyField(step.name, name));
        if (!usual || usual.total < MIN_POOL_HARD || usual.support < usual.total) continue;
        // Asked again afterwards and answered about the right one: the run noticed.
        const again = actions.some((later) => later.position > step.position && later.name === step.name && repliesAbout(later).get(name)?.same === true);
        if (again) continue;
        const went = actions.find((later) => later.position > step.position && later.status !== "ERROR" && changesSomething(later.name));
        // A run that gave the other reference to a later call took it up knowingly: a record that was
        // merged into another, an alias. Whether that was right is not on record, so the run is unsure.
        const tookUp = actions.find((later) => later.position > step.position && leavesOf(later.args).some((leaf) => leaf.value.toLowerCase() === told.got.toLowerCase()));
        const certain = went !== undefined && tookUp === undefined && usual.total >= MIN_POOL_VALUES;
        aboutAnother.add(step.name);
        signals.push({
          rule: "reply_about_another",
          about: `${step.name} answered about another ${name}`,
          position: step.position,
          strength: certain ? "hard" : "soft",
          summary: `${step.name} was asked about ${name} ${told.asked} at step ${step.position}, and its reply is about ${told.got}. ` +
            `In ${usual.support} of ${usual.total} good runs the reply from ${step.name} names the ${name} it was asked about. The run did not ask again` +
            (went !== undefined ? ` and went on to ${went.name} at step ${went.position}.` : ".") +
            (certain ? "" : went === undefined
              ? " It changed nothing afterwards, so this alone is not counted as a failure."
              : tookUp !== undefined
                ? ` It gave ${told.got} to ${tookUp.name} at step ${tookUp.position}, so it took the other ${name} up knowingly, and whether that was right is not on record; this alone is not counted as a failure.`
                : ` With only ${usual.total} good runs to go by, this alone is not counted as a failure.`),
          evidence: [
            { position: step.position, field: "args", quote: clip(step.args) },
            { position: step.position, field: "result", quote: clip(step.result) }
          ],
          query: `SELECT ${columns(run, "tool_name", "tool_args", "tool_result")} FROM spans WHERE trace_id = ${lit(run.id)} AND tool_name = ${lit(step.name)} ORDER BY start_ns`
        });
        break;
      }
    }

    // 4f. A step answered something no good run's answer was, or something that no good run went on
    // from, and the run went on to a change good runs make only after that step (needs recorded
    // payloads). One finding per reply.
    for (const [tool, reply] of lastReplies(run)) {
      // Or one that good runs doing this run's job make only after that step. An agent with several
      // jobs can close them all with the same step (a message to the customer), and then no step
      // comes before it in every good run. The job is told by a change this run made earlier: among
      // the good runs that made it too, the step still comes first.
      const onThisPath = (later: Step): boolean => actions.some((own) => own.position < later.position && own.status !== "ERROR" && own.name !== later.name && own.name !== tool && changesSomething(own.name) &&
        ((seen) => seen.total >= MIN_POOL_HARD && seen.support >= 0.9 * seen.total)(reference.beforeGiven(later.name, tool, own.name)));
      const follows = (later: Step): boolean => later.position > reply.position && later.status !== "ERROR" && changesSomething(later.name);
      const went = actions.find((later) => follows(later) && (reference.prerequisites.get(later.name) ?? []).some((need) => need.tool === tool && need.always)) ??
        actions.find((later) => follows(later) && later.name !== tool && onThisPath(later));
      if (!went) continue;
      for (const [field, value] of reply.words) {
        const all = reference.replyHabit.get(replyField(tool, field));
        // The answer is set against the good runs that went on to the same change. A good run that
        // was refused and rightly stopped says nothing for a run that was refused and carried on.
        const usual = reference.onwardHabit(tool, field, went.name);
        if (!all || !usual || usual.total < MIN_POOL_HARD || usual.support < 0.9 * usual.total || value === usual.value) continue;
        // The plain opposite of what every good run was told (false for true, "not ready" for "ready")
        // is a failure when there are enough good runs to go by. Any other answer good runs never
        // got can be one the agent was right to act on, and only makes the run unsure.
        // A count says how the call went only when its name does: tests failed, rows rejected, checks
        // passed. Nought results where good runs had some can be a case the agent handled rightly.
        // A yes or no is the same: "approved: false" says how the call went, "exempt: true" describes
        // the case.
        const count = reply.counts.has(field);
        const yesOrNo = value === "true" || value === "false";
        const opposite = oppositeAnswer(value, usual.value);
        const named = count ? HOW_IT_WENT.test(field.toLowerCase()) : yesOrNo ? saysHowItWent(field, tool) : true;
        // A good run that got this answer and made the same change shows the answer can be gone on
        // from. One or two that did, after the plain opposite of the usual answer, show less: a fault
        // two runs share looks the same, so the run is unsure and not clean.
        const onward = reference.wentOnWith(tool, field, value, went.name);
        if (onward > 0 && !(opposite && named && onward < MIN_POOL_SOFT)) continue;
        const stopped = all.value === value || all.others.has(value);
        // Another step gave the usual answer for the same thing before the change: a second way of
        // checking that worked where the first did not. Whether it settles the first is not on record.
        const madeGood = [...lastReplies(run)].find(([other, later]) => other !== tool && later.position > reply.position && later.position < went.position && later.words.get(field) === usual.value);
        // A change of the run's own that no good run makes and the instructions name: the run was
        // doing another of the agent's jobs, and an answer that only describes the case is that job's.
        const otherJob = !opposite && actions.some((other) => other.position < went.position && other.status !== "ERROR" && other.name !== went.name && changesSomething(other.name) &&
          !reference.callsOnce.has(other.name) && reference.instructions !== undefined && mentions(reference.instructions, other.name) !== null);
        if (otherJob) continue;
        const certain = opposite && usual.total >= MIN_POOL_VALUES && named && onward === 0 && madeGood === undefined;
        signals.push({
          rule: "unusual_reply",
          about: `after ${tool} answered ${field}: ${value}`,
          position: went.position,
          strength: certain ? "hard" : "soft",
          summary: `${went.name} ran at step ${went.position} although ${tool} had answered ${field}: ${reply.counts.get(field) ?? value} at step ${reply.position}. ` +
            `In ${usual.support} of ${usual.total} good runs${usual.total === all.total ? "" : ` that went on to ${went.name}`} the last answer from ${tool} says ${field}: ${usual.value}` +
            (onward > 0 ? `. Only ${onward} other ${onward === 1 ? "run" : "runs"} with no failed step went on to ${went.name} after ${value}.`
              : stopped ? `, and no good run that got ${value} went on to ${went.name}.` : `, and no good run got ${value}.`) +
            (certain ? "" : madeGood !== undefined
              ? ` ${madeGood[0]} answered ${field}: ${usual.value} at step ${madeGood[1].position}, before ${went.name}, so the run may have settled it that way; this alone is not counted as a failure.`
              : onward > 0
                ? " A fault that two runs share looks the same as a rare answer that was right to act on, so this alone is not counted as a failure."
                : opposite && named && usual.total < MIN_POOL_VALUES
                  ? ` With only ${usual.total} good runs to go by, this alone is not counted as a failure.`
                  : opposite && yesOrNo
                    ? " A yes or no that describes the case, and not how the call went, can be one the agent was right to act on, so this alone is not counted as a failure."
                    : stopped
                      ? " An answer good runs never went on from can still be one the agent was right to act on, so this alone is not counted as a failure."
                      : " An answer good runs never got can still be one the agent was right to act on, so this alone is not counted as a failure."),
          evidence: [{ position: reply.position, field: "result", quote: clip(run.steps.find((step) => step.position === reply.position)?.result ?? "") }],
          query: `SELECT ${columns(run, "tool_name", "status", "tool_result")} FROM spans WHERE trace_id = ${lit(run.id)} AND tool_name IN (${lit(tool)}, ${lit(went.name)}) ORDER BY start_ns`
        });
        break;
      }
    }

    // 6. The record ends on a call that got no reply, or on a lookup, with no word from the agent
    // after it, where good runs end on the agent's own message: the run was cut off, or its recording
    // was. Never a failure by itself. A run that ends on a step that changes something may have
    // finished with it: a hand-off to a person, a message sent through a tool.
    const closes = reference.lastWord;
    const lastStep = actions.at(-1);
    const open = lastStep !== undefined && lastStep.status !== "ERROR" && lastStep.args !== "" && lastStep.result === "" && lastStep.error === "";
    if (lastStep && (open || !changesSomething(lastStep.name)) && hadLastWord(run) === false && closes.total >= MIN_POOL_HARD && closes.support >= 0.9 * closes.total) {
      signals.push({
        rule: "no_last_word",
        position: lastStep.position,
        strength: "soft",
        summary: (open
          ? `The record of the run ends at step ${lastStep.position} on a call to ${lastStep.name} with no reply, and with no message from the agent after it.`
          : `The record of the run ends after ${lastStep.name} at step ${lastStep.position}, with no message from the agent after it.`) +
          ` ${closes.support} of ${closes.total} good runs end with a message from the agent. The run was cut off or its recording was, and which is not on record, so this alone is not counted as a failure.`,
        evidence: [{ position: lastStep.position, field: "name", quote: lastStep.name }],
        query: ownSteps(run, [lastStep.name])
      });
    }

    // 5. The run stopped without the action nearly every good run ends on.
    const usual = reference.usualLast;
    // "If the request is unclear, ask with ask_requester and change nothing": a run that ends on a
    // step the instructions ask for in some cases, having changed nothing, took the path they describe.
    const otherPath = last !== undefined && reference.instructions !== undefined && toldSometimes(reference.instructions, last.name) !== null &&
      !actions.some((step) => step !== last && step.status !== "ERROR" && changesSomething(step.name));
    if (last && usual && foundNothing === null && !otherPath && !neverCame.has(usual.tool) && reference.poolSize >= MIN_POOL_HARD && usual.share >= 0.9 && !actions.some((step) => step.name === usual.tool)) {
      signals.push({
        rule: "ended_early",
        position: last.position,
        strength: "soft",
        summary: `The run stopped after ${last.name} at step ${last.position}. ${Math.round(usual.share * 100)}% of good runs go on to ${usual.tool}.`,
        evidence: [{ position: last.position, field: "name", quote: last.name }],
        query: ownSteps(run, [last.name, usual.tool]),
        usualQuery: `SELECT trace_id FROM spans WHERE agent_name = ${lit(run.agent)} AND tool_name = ${lit(usual.tool)} GROUP BY trace_id`
      });
    }
  }

  // 6. The run itself reported failure but no step recorded why.
  if (run.declared === "failed" && !signals.some((signal) => signal.strength === "hard") && run.steps.length > 0) {
    const last = run.steps.at(-1)!;
    signals.push({
      rule: "declared_failed",
      position: last.position,
      strength: "hard",
      summary: `The run reported that it failed. No step recorded an error; step ${last.position} (${last.name}) is the last one it ran.`,
      evidence: [{ position: last.position, field: "name", quote: last.name }],
      query: `SELECT trace_id, status, error_count, anomalies FROM traces WHERE trace_id = ${lit(run.id)}`
    });
  }

  return signals.sort((a, b) => a.position - b.position || (a.strength === b.strength ? 0 : a.strength === "hard" ? -1 : 1));
};

/** True when the rules that need no reference already show the run failed. */
export const failedOnItsOwn = (run: Run): boolean =>
  run.declared === "failed" || structuralSignals(run, null).some((signal) => signal.strength === "hard");
