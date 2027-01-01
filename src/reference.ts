import { lit, type TrajectDb } from "./trajectdb.ts";
import { changesSomething, CLOSING, closingSource, hadLastWord, isAction, lastReplies, MIN_POOL_HARD, MIN_POOL_SOFT, repliesAbout, replyField, USUAL_SHARE, valueSources, type ReferenceStats } from "./signals.ts";
import type { Run, Split, Step } from "./types.ts";

/** What one good run contributes to the pool's figures. */
interface Contribution {
  /** Actions the run takes at least once. */
  actions: Set<string>;
  /** "A<T": T succeeded before the run's first call of A. */
  before: Set<string>;
  /** Successful calls per action. */
  okCalls: Map<string, number>;
  /** "A>F": F was called at some point after A first succeeded. */
  after: Set<string>;
  last: string;
  /** For each named value the run gives a changing call: whether every one was in an earlier reply. */
  values: Map<string, boolean>;
  /** For each named value of a changing call: was every value given under it in a reply or in the user's words? */
  given: Map<string, boolean>;
  /** For each field of a tool's last reply that says something in a word: the word. */
  replies: Map<string, string>;
  /** For each reference a step was asked about that its reply names under the same name: was it the one asked, every time? */
  about: Map<string, boolean>;
  /** Whether a message of the agent's comes after its last step; null when that cannot be told. */
  spoke: boolean | null;
}

const contributionOf = (run: Run, instructions?: string): Contribution => {
  const actions = new Set<string>();
  const before = new Set<string>();
  const doneOk = new Set<string>();
  const okCalls = new Map<string, number>();
  const after = new Set<string>();
  let last = "";
  for (const step of run.steps.filter(isAction)) {
    for (const done of doneOk) if (done !== step.name) after.add(`${done}>${step.name}`);
    if (!actions.has(step.name)) {
      for (const tool of doneOk) if (tool !== step.name) before.add(`${step.name}<${tool}`);
      actions.add(step.name);
    }
    if (step.status !== "ERROR") {
      doneOk.add(step.name);
      okCalls.set(step.name, (okCalls.get(step.name) ?? 0) + 1);
    }
    last = step.name;
  }
  const sources = valueSources(run, instructions ?? run.instructions ?? "");
  const values = new Map([...sources].map(([name, source]) => [name, source.fromReply]));
  const given = new Map([...sources].map(([name, source]) => [name, source.nowhere === null]));
  const closing = closingSource(run);
  if (closing) values.set(CLOSING, closing.stray.length === 0);
  const replies = new Map<string, string>();
  for (const [tool, reply] of lastReplies(run)) for (const [field, value] of reply.words) replies.set(replyField(tool, field), value);
  const about = new Map<string, boolean>();
  for (const step of run.steps.filter(isAction)) {
    for (const [name, told] of repliesAbout(step)) about.set(replyField(step.name, name), (about.get(replyField(step.name, name)) ?? true) && told.same);
  }
  return { actions, before, okCalls, after, last, values, given, replies, about, spoke: hadLastWord(run) };
};

/**
 * The pool of good runs of one agent, with figures that can be read with any one
 * run left out, so a run is never compared with itself.
 */
export class ReferencePool {
  readonly runs: Run[];
  private readonly contributions = new Map<string, Contribution>();
  private readonly actionCount = new Map<string, number>();
  private readonly beforeCount = new Map<string, number>();
  private readonly lastCount = new Map<string, number>();
  private readonly okCount = new Map<string, number>();
  private readonly afterCount = new Map<string, number>();
  private readonly bothOkCount = new Map<string, number>();
  private readonly instructionCount = new Map<string, number>();

  constructor(goodRuns: Run[]) {
    this.runs = goodRuns;
    // The instructions more than half of these runs ran under. What a run may work out for itself (a
    // day the instructions ask for) is read from them for every run in the pool, so a run whose own
    // instructions were changed does not count as having been given what it made up.
    const texts = new Map<string, number>();
    for (const run of goodRuns) if (run.instructions) texts.set(run.instructions, (texts.get(run.instructions) ?? 0) + 1);
    const top = [...texts].sort((a, b) => b[1] - a[1])[0];
    const shared = top !== undefined && top[1] * 2 > [...texts.values()].reduce((sum, n) => sum + n, 0) ? top[0] : undefined;
    for (const run of goodRuns) {
      const c = contributionOf(run, shared);
      this.contributions.set(run.id, c);
      for (const action of c.actions) this.actionCount.set(action, (this.actionCount.get(action) ?? 0) + 1);
      for (const pair of c.before) this.beforeCount.set(pair, (this.beforeCount.get(pair) ?? 0) + 1);
      for (const action of c.okCalls.keys()) this.okCount.set(action, (this.okCount.get(action) ?? 0) + 1);
      for (const pair of c.after) this.afterCount.set(pair, (this.afterCount.get(pair) ?? 0) + 1);
      const lookups = [...c.okCalls.keys()].filter((tool) => !changesSomething(tool)).sort();
      for (const [i, a] of lookups.entries()) for (const b of lookups.slice(i + 1)) this.bothOkCount.set(`${a}|${b}`, (this.bothOkCount.get(`${a}|${b}`) ?? 0) + 1);
      if (c.last !== "") this.lastCount.set(c.last, (this.lastCount.get(c.last) ?? 0) + 1);
      if (run.instructions) this.instructionCount.set(run.instructions, (this.instructionCount.get(run.instructions) ?? 0) + 1);
    }
  }

  /** The instructions more than half of the other good runs ran under, among those that recorded any. */
  private instructionsWithout(runId: string): string | undefined {
    const own = this.runs.find((run) => run.id === runId)?.instructions;
    let recorded = 0;
    let best: { text: string; count: number } | null = null;
    for (const [text, rawCount] of this.instructionCount) {
      const count = rawCount - (text === own ? 1 : 0);
      recorded += count;
      if (count > 0 && (best === null || count > best.count)) best = { text, count };
    }
    return best !== null && best.count * 2 > recorded ? best.text : undefined;
  }

  /** Figures from every good run except the one named. */
  statsWithout(runId: string): ReferenceStats {
    const own = this.contributions.get(runId);
    const poolSize = this.runs.length - (own ? 1 : 0);
    const prerequisites: ReferenceStats["prerequisites"] = new Map();
    for (const [pair, rawCount] of this.beforeCount) {
      const [action, tool] = pair.split("<") as [string, string];
      const withAction = (this.actionCount.get(action) ?? 0) - (own?.actions.has(action) ? 1 : 0);
      const count = rawCount - (own?.before.has(pair) ? 1 : 0);
      if (withAction < MIN_POOL_SOFT) continue;
      const share = count / withAction;
      const always = withAction >= MIN_POOL_HARD ? share >= 0.9 : share === 1;
      // Most good runs but not nearly all. Kept apart: a fault that several runs share
      // lowers the share exactly as an optional step would, so the rules treat it with more care.
      const usually = !always && withAction >= MIN_POOL_HARD && share >= USUAL_SHARE;
      if (!always && !usually) continue;
      if (!prerequisites.has(action)) prerequisites.set(action, []);
      prerequisites.get(action)!.push({ tool, support: count, total: withAction, always });
    }
    // The same figures the other way round: what good runs go on to do once an action has succeeded.
    const followUps: ReferenceStats["followUps"] = new Map();
    for (const [pair, rawCount] of this.afterCount) {
      const [action, tool] = pair.split(">") as [string, string];
      const withAction = (this.okCount.get(action) ?? 0) - (own?.okCalls.has(action) ? 1 : 0);
      const count = rawCount - (own?.after.has(pair) ? 1 : 0);
      if (withAction < MIN_POOL_SOFT) continue;
      const share = count / withAction;
      const always = withAction >= MIN_POOL_HARD ? share >= 0.9 : share === 1;
      const usually = !always && withAction >= MIN_POOL_HARD && share >= USUAL_SHARE;
      if (!always && !usually) continue;
      if (!followUps.has(action)) followUps.set(action, []);
      followUps.get(action)!.push({ tool, support: count, total: withAction, always });
    }
    let usualLast: ReferenceStats["usualLast"] = null;
    const withLast = [...this.lastCount.values()].reduce((sum, n) => sum + n, 0) - (own && own.last !== "" ? 1 : 0);
    for (const [tool, rawCount] of this.lastCount) {
      const count = rawCount - (own?.last === tool ? 1 : 0);
      if (withLast > 0 && (usualLast === null || count / withLast > usualLast.share)) usualLast = { tool, share: count / withLast };
    }
    const lastWord = { support: 0, total: 0 };
    for (const [id, c] of this.contributions) {
      if (id === runId || c.spoke === null) continue;
      lastWord.total++;
      if (c.spoke) lastWord.support++;
    }
    const callsOnce = new Map<string, { once: number; total: number }>();
    for (const [id, c] of this.contributions) {
      if (id === runId) continue;
      for (const action of c.actions) {
        const seen = callsOnce.get(action) ?? { once: 0, total: 0 };
        callsOnce.set(action, { once: seen.once + (c.okCalls.get(action) === 1 ? 1 : 0), total: seen.total + 1 });
      }
    }
    // Two lookups stand in for each other when nearly every good run succeeds at one of them and hardly any at both.
    const standIns: ReferenceStats["standIns"] = new Map();
    const okWithout = (tool: string): number => (this.okCount.get(tool) ?? 0) - (own?.okCalls.has(tool) ? 1 : 0);
    const lookups = [...this.okCount.keys()].filter((tool) => !changesSomething(tool) && okWithout(tool) >= MIN_POOL_SOFT).sort();
    for (const [i, a] of lookups.entries()) {
      for (const b of lookups.slice(i + 1)) {
        const both = (this.bothOkCount.get(`${a}|${b}`) ?? 0) - (own?.okCalls.has(a) && own.okCalls.has(b) ? 1 : 0);
        const either = okWithout(a) + okWithout(b) - both;
        if (both > 0.1 * Math.min(okWithout(a), okWithout(b)) || either < 0.9 * poolSize) continue;
        standIns.set(a, [...(standIns.get(a) ?? []), b]);
        standIns.set(b, [...(standIns.get(b) ?? []), a]);
      }
    }
    const valueFromReply: ReferenceStats["valueFromReply"] = new Map();
    for (const [id, c] of this.contributions) {
      if (id === runId) continue;
      for (const [name, fromReply] of c.values) {
        const seen = valueFromReply.get(name) ?? { support: 0, total: 0 };
        valueFromReply.set(name, { support: seen.support + (fromReply ? 1 : 0), total: seen.total + 1 });
      }
    }
    const valueGiven: ReferenceStats["valueGiven"] = new Map();
    for (const [id, c] of this.contributions) {
      if (id === runId) continue;
      for (const [name, ok] of c.given) {
        const seen = valueGiven.get(name) ?? { support: 0, total: 0 };
        valueGiven.set(name, { support: seen.support + (ok ? 1 : 0), total: seen.total + 1 });
      }
    }
    const answers = new Map<string, Map<string, number>>();
    for (const [id, c] of this.contributions) {
      if (id === runId) continue;
      for (const [field, value] of c.replies) {
        if (!answers.has(field)) answers.set(field, new Map());
        answers.get(field)!.set(value, (answers.get(field)!.get(value) ?? 0) + 1);
      }
    }
    const replyHabit: ReferenceStats["replyHabit"] = new Map();
    for (const [field, counts] of answers) {
      const [value, support] = [...counts].sort((a, b) => b[1] - a[1])[0]!;
      replyHabit.set(field, { value, support, total: [...counts.values()].reduce((sum, n) => sum + n, 0), others: new Set([...counts.keys()].filter((other) => other !== value)) });
    }
    const instructions = this.instructionsWithout(runId);
    const beforeGiven = (action: string, tool: string, alsoUsing: string): { support: number; total: number } => {
      let support = 0;
      let total = 0;
      for (const [id, c] of this.contributions) {
        if (id === runId || !c.actions.has(action) || !c.actions.has(alsoUsing)) continue;
        total++;
        if (c.before.has(`${action}<${tool}`)) support++;
      }
      return { support, total };
    };
    const reachedAnotherWay = (action: string, tool: string): number => {
      const usedWithCheck = new Set<string>();
      const without: Set<string>[] = [];
      for (const [id, c] of this.contributions) {
        if (id === runId || !c.actions.has(action)) continue;
        if (c.before.has(`${action}<${tool}`)) for (const name of c.actions) usedWithCheck.add(name);
        else without.push(c.actions);
      }
      return without.filter((names) => [...names].some((name) => !usedWithCheck.has(name))).length;
    };
    // What a step answered in the good runs that went on to an action after it: the commonest answer and how many share it.
    const onwardHabit = (tool: string, field: string, action: string): { value: string; support: number; total: number } | null => {
      const counts = new Map<string, number>();
      for (const [id, c] of this.contributions) {
        const value = c.replies.get(replyField(tool, field));
        if (id === runId || value === undefined || !c.after.has(`${tool}>${action}`)) continue;
        counts.set(value, (counts.get(value) ?? 0) + 1);
      }
      const top = [...counts].sort((a, b) => b[1] - a[1])[0];
      return top ? { value: top[0], support: top[1], total: [...counts.values()].reduce((sum, n) => sum + n, 0) } : null;
    };
    const wentOnWith = (tool: string, field: string, value: string, action: string): number => {
      let count = 0;
      for (const [id, c] of this.contributions) {
        if (id !== runId && c.replies.get(replyField(tool, field)) === value && c.after.has(`${tool}>${action}`)) count++;
      }
      return count;
    };
    const caseOf = (lookup: string, field: string, habit: "before" | "after", action: string, tool: string): { value: string; support: number; total: number; answers: string[] } | null => {
      const counts = new Map<string, number>();
      for (const [id, c] of this.contributions) {
        const value = c.replies.get(replyField(lookup, field));
        if (id === runId || value === undefined || !(habit === "before" ? c.before.has(`${action}<${tool}`) : c.after.has(`${action}>${tool}`))) continue;
        counts.set(value, (counts.get(value) ?? 0) + 1);
      }
      const sorted = [...counts].sort((a, b) => b[1] - a[1]);
      const top = sorted[0];
      return top ? { value: top[0], support: top[1], total: [...counts.values()].reduce((sum, n) => sum + n, 0), answers: sorted.map(([value]) => value) } : null;
    };
    const sameCaseWithout = (lookup: string, field: string, value: string, habit: "before" | "after", action: string, tool: string): number => {
      let count = 0;
      for (const [id, c] of this.contributions) {
        if (id === runId || c.replies.get(replyField(lookup, field)) !== value) continue;
        if (habit === "before" ? c.actions.has(action) && !c.before.has(`${action}<${tool}`) : (c.okCalls.get(action) ?? 0) > 0 && !c.after.has(`${action}>${tool}`)) count++;
      }
      return count;
    };
    const namesWhatWasAsked: ReferenceStats["namesWhatWasAsked"] = new Map();
    for (const [id, c] of this.contributions) {
      if (id === runId) continue;
      for (const [name, same] of c.about) {
        const seen = namesWhatWasAsked.get(name) ?? { support: 0, total: 0 };
        namesWhatWasAsked.set(name, { support: seen.support + (same ? 1 : 0), total: seen.total + 1 });
      }
    }
    return { poolSize, prerequisites, followUps, usualLast, lastWord, callsOnce, standIns, valueFromReply, valueGiven, replyHabit, namesWhatWasAsked, beforeGiven, reachedAnotherWay, onwardHabit, wentOnWith, caseOf, sameCaseWithout, ...(instructions !== undefined ? { instructions } : {}) };
  }
}

const key = (step: Step): string => `${step.kind}:${step.name}:${step.status === "ERROR" ? "ERROR" : "OK"}`;

const sequenceOf = (run: Run): Step[] => {
  const actions = run.steps.filter(isAction);
  return actions.length > 0 ? actions : run.steps;
};

/** Length of the longest common subsequence of two key lists. */
const lcs = (a: string[], b: string[]): number => {
  const row = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = 0;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j]!;
      row[j] = a[i - 1] === b[j - 1] ? diagonal + 1 : Math.max(above, row[j - 1]!);
      diagonal = above;
    }
  }
  return row[b.length]!;
};

/** The good run whose steps overlap most with this run's. */
export const nearestGood = (run: Run, pool: Run[]): Run | null => {
  const mine = sequenceOf(run).map((step) => `${step.kind}:${step.name}`);
  let best: Run | null = null;
  let bestScore = -1;
  for (const good of pool) {
    if (good.id === run.id) continue;
    const theirs = sequenceOf(good).map((step) => `${step.kind}:${step.name}`);
    if (theirs.length === 0) continue;
    const score = lcs(mine, theirs) / Math.max(mine.length, theirs.length, 1);
    if (score > bestScore) {
      best = good;
      bestScore = score;
    }
  }
  return bestScore > 0 ? best : null;
};

/** Where the run stops doing what the good run did, with TrajectDB's own diff as the record. */
export const splitAgainst = async (db: TrajectDb, run: Run, good: Run, poolSize: number, unsure = false): Promise<Split> => {
  const query = `DIFF TRAJECTORIES ${lit(run.id)} VS ${lit(good.id)}`;
  const diff = await db.query(query);
  const mine = sequenceOf(run);
  const theirs = sequenceOf(good);
  let same = 0;
  while (same < mine.length && same < theirs.length && key(mine[same]!) === key(theirs[same]!)) same++;
  return {
    goodRunId: good.id,
    position: same < mine.length ? mine[same]!.position : null,
    sameSteps: same === mine.length && same === theirs.length,
    poolSize,
    ...(unsure ? { unsure: true as const } : {}),
    rows: diff.rows.map((row) => ({
      op: String(row["op"] ?? ""),
      a: String(row["label_a"] ?? ""),
      b: String(row["label_b"] ?? ""),
      stepA: typeof row["step_a"] === "number" ? row["step_a"] : null,
      stepB: typeof row["step_b"] === "number" ? row["step_b"] : null,
      detail: String(row["detail"] ?? "")
    })),
    query
  };
};

/** Ids of error-free runs of an agent that TrajectDB already holds. */
export const errorFreeRunIds = async (db: TrajectDb, agent: string, limit = 200): Promise<string[]> => {
  const result = await db.query(
    `SELECT trace_id FROM traces WHERE agent_name = ${lit(agent)} AND error_count = 0 ORDER BY start_ns DESC LIMIT ${limit}`
  );
  return result.rows.map((row) => String(row["trace_id"] ?? "")).filter((id) => id !== "");
};
