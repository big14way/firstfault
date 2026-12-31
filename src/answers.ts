// Read an answer key for a set of runs, whatever shape it comes in, and score findings against it.
// This only measures the checker after it has run: an answer key is never loaded into TrajectDB
// and nothing here is used by a check.

export interface Answer {
  runId: string;
  /** Did the run fail, as far as the key says. null when the key does not say. */
  failed: boolean | null;
  /** The step the key marks, as the key counts it. */
  step: number | null;
  spanId: string | null;
  stepName: string | null;
}

/** The part of a finding the score needs. */
export interface Scored {
  runId: string;
  /** The id the input file gave the run, when it was stored under another. A key names the run by this one. */
  sourceId?: string;
  verdict: "FAILED" | "UNSURE" | "CLEAN";
  firstWrongStep: { position: number; recordedIndex: number | null; spanId?: string; name?: string } | null;
}

type Row = Record<string, unknown>;

const isObject = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const plain = (key: string): string => key.toLowerCase().replace(/[^a-z0-9]/g, "");

const ID_KEYS = ["traceid", "runid", "run", "trace", "sessionid", "id", "episodeid", "taskid", "name", "file", "filename"];
const FAILED_KEYS = ["failed", "isfailure", "isfailed", "hasfailure", "failure", "fail", "faulty", "hasfault", "haserror", "isanomalous", "anomaly"];
const PASSED_KEYS = ["passed", "pass", "success", "succeeded", "issuccess", "iscorrect", "correct", "ok", "healthy", "clean"];
const WORD_KEYS = ["label", "verdict", "status", "outcome", "result", "groundtruth", "expected", "answer", "class"];
const STEP_KEYS = [
  "failurestep", "failedstep", "failingstep", "firstwrongstep", "firstfailurestep", "firstfailedstep", "firstfailingstep", "mistakestep",
  "rootcausestep", "faultstep", "errorstep", "failurestepindex", "failureindex", "stepindex", "stepnumber", "step"
];
const SPAN_KEYS = ["failurespanid", "failedspanid", "failingspanid", "firstwrongspanid", "rootcausespanid", "faultspanid", "spanid"];
const NAME_KEYS = ["failuretool", "failedtool", "failingtool", "failurestepname", "failedstepname", "stepname", "toolname", "tool"];
const WRAPPERS = ["answers", "labels", "runs", "data", "items", "records", "results", "groundtruth", "traces"];

const HEALTHY_WORD = /^(pass|passed|success|succeeded|successful|ok|good|clean|correct|healthy|fine|none|normal|no|false|0|n\/a|null|-)?$|no[ _-]?(failure|fault|error|issue)/i;
const FAILED_WORD = /fail|fault|error|bad|wrong|anomal|incorrect|unhealthy|broken|yes|true|^1$/i;

const lookup = (row: Row, keys: string[]): { found: boolean; value: unknown } => {
  const byPlain = new Map(Object.entries(row).map(([key, value]) => [plain(key), value]));
  for (const key of keys) if (byPlain.has(key)) return { found: true, value: byPlain.get(key) };
  return { found: false, value: undefined };
};

const empty = (value: unknown): boolean => value === null || value === undefined || (typeof value === "string" && /^(|null|none|n\/a|nan|-)$/i.test(value.trim()));

const truth = (value: unknown): boolean | null => {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value !== "string" || value.trim() === "") return null;
  if (/^(true|yes|y|1)$/i.test(value.trim())) return true;
  if (/^(false|no|n|0)$/i.test(value.trim())) return false;
  return null;
};

const word = (value: unknown): boolean | null => {
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") return null;
  if (HEALTHY_WORD.test(value.trim())) return false;
  return FAILED_WORD.test(value) ? true : null;
};

const stepNumber = (value: unknown): number | null => {
  if (typeof value === "number") return Number.isInteger(value) && value >= 0 ? value : null;
  if (typeof value !== "string") return null;
  const digits = value.match(/\d+/);
  return digits && !/^-/.test(value.trim()) ? Number(digits[0]) : null;
};

const toAnswer = (row: Row): Answer | null => {
  const id = lookup(row, ID_KEYS).value;
  if (typeof id !== "string" && typeof id !== "number") return null;

  let failed: boolean | null = null;
  const said = lookup(row, FAILED_KEYS);
  const passed = lookup(row, PASSED_KEYS);
  const worded = lookup(row, WORD_KEYS);
  if (said.found && truth(said.value) !== null) failed = truth(said.value);
  else if (said.found && word(said.value) !== null) failed = word(said.value);
  else if (passed.found && truth(passed.value) !== null) failed = !truth(passed.value);
  else if (worded.found) failed = word(worded.value);

  const stepField = lookup(row, STEP_KEYS);
  const spanField = lookup(row, SPAN_KEYS);
  const nameField = lookup(row, NAME_KEYS);
  const step = stepNumber(stepField.value);
  const spanId = typeof spanField.value === "string" && !empty(spanField.value) ? spanField.value : null;
  const stepName = typeof nameField.value === "string" && !empty(nameField.value) ? nameField.value : null;
  // A key that only marks steps: a marked step means the run failed, an empty mark means it did not.
  if (failed === null && (step !== null || spanId !== null)) failed = true;
  else if (failed === null && stepField.found && empty(stepField.value)) failed = false;
  else if (failed === null && stepField.found && typeof stepField.value === "number" && stepField.value < 0) failed = false;
  return { runId: String(id), failed, step: failed === false ? null : step, spanId: failed === false ? null : spanId, stepName: failed === false ? null : stepName };
};

/** Split one line of a comma, tab or semicolon separated table, minding quotes. */
const cells = (line: string, separator: string): string[] => {
  const out: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i]!;
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') { cell += '"'; i++; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === separator) { out.push(cell); cell = ""; }
    else cell += char;
  }
  out.push(cell);
  return out.map((value) => value.trim());
};

const tableRows = (raw: string): Row[] => {
  const lines = raw.split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length < 2) return [];
  const separator = ["\t", ";", ","].find((candidate) => lines[0]!.includes(candidate)) ?? ",";
  const header = cells(lines[0]!, separator);
  return lines.slice(1).map((line) => Object.fromEntries(cells(line, separator).map((value, i) => [header[i] ?? `column${i}`, value])));
};

/**
 * One answer that covers several recordings of the same run, each with an id of its own:
 * {"failed": true, "thin": {"runId": "a1"}, "rich": {"runId": "b2", "firstWrongStep": 4}}.
 */
const perRecording = (row: Row): Row[] => {
  if (lookup(row, ID_KEYS).found) return [row];
  const inner = Object.values(row).filter((value): value is Row => isObject(value) && lookup(value, ID_KEYS).found);
  if (inner.length === 0) return [row];
  const shared = Object.fromEntries(Object.entries(row).filter(([, value]) => !isObject(value) && !Array.isArray(value)));
  return inner.map((one) => ({ ...shared, ...Object.fromEntries(Object.entries(one).filter(([, value]) => !Array.isArray(value))) }));
};

const rowsOf = (value: unknown): Row[] => {
  if (Array.isArray(value)) return value.filter(isObject).flatMap(perRecording);
  if (!isObject(value)) return [];
  const wrapper = Object.keys(value).find((key) => WRAPPERS.includes(plain(key)) && (Array.isArray(value[key]) || isObject(value[key])));
  if (wrapper !== undefined) return rowsOf(value[wrapper]);
  // An object keyed by run id: {"run-1": {"failed": true}} or {"run-1": 3} or {"run-1": "pass"}.
  return Object.entries(value).map(([id, inner]) => {
    if (isObject(inner)) return { ...inner, id: lookup(inner, ID_KEYS).found ? lookup(inner, ID_KEYS).value : id };
    if (typeof inner === "number") return { id, failure_step: inner };
    return { id, label: inner === null ? "none" : inner };
  });
};

/** Read an answer key: JSON (a list, an object keyed by run id, or either inside a wrapper), one JSON object per line, or a table with a header row. */
export const parseAnswers = (raw: string): Answer[] => {
  const text = raw.replace(/^\uFEFF/, "").trim();
  let rows: Row[];
  try {
    rows = rowsOf(JSON.parse(text));
  } catch {
    const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
    try {
      rows = lines.map((line) => JSON.parse(line) as unknown).filter(isObject);
    } catch {
      rows = tableRows(text);
    }
  }
  const answers = rows.map(toAnswer).filter((answer): answer is Answer => answer !== null);
  if (answers.length === 0) throw new Error("No answers recognised. Each answer needs a run id (trace_id, run_id or id) and either a pass/fail field or the failing step.");
  return answers;
};

export interface Score {
  /** Runs with an answer and a finding. */
  matched: number;
  answersWithoutRun: string[];
  runsWithoutAnswer: number;
  failures: number;
  healthy: number;
  found: number;
  foundCountingUnsure: number;
  missed: string[];
  falseAlarms: string[];
  unsureOnHealthy: number;
  /** Found failures for which the key marks a step. */
  stepsMarked: number;
  rightStep: number;
  withinOneStep: number;
  /** How the key's steps line up with the run. The key does not say, so the way that agrees most is used. */
  stepsMatched: "counting from 1" | "counting from 0" | "by the recorded step number" | "by span id" | "by step name" | "not at all";
}

const idKey = (id: string): string => id.trim().toLowerCase().replace(/\.(json|jsonl|ndjson)(\.gz)?$/, "");

/** Compare findings with an answer key. Run ids are matched exactly, then without case and file endings, then as a unique part of each other. */
export const scoreAgainst = (findings: Scored[], answers: Answer[]): Score => {
  const byId = new Map(findings.map((finding) => [idKey(finding.runId), finding]));
  // The id the input file gave the run wins over the spelling it was stored under.
  for (const finding of findings) if (finding.sourceId !== undefined) byId.set(idKey(finding.sourceId), finding);
  const pairs: { answer: Answer; finding: Scored }[] = [];
  const answersWithoutRun: string[] = [];
  const used = new Set<string>();
  for (const answer of answers) {
    const key = idKey(answer.runId);
    let finding = byId.get(key);
    if (!finding) {
      const partial = findings.filter((candidate) => idKey(candidate.runId).includes(key) || key.includes(idKey(candidate.runId)));
      if (partial.length === 1) finding = partial[0];
    }
    if (!finding || used.has(finding.runId)) answersWithoutRun.push(answer.runId);
    else {
      used.add(finding.runId);
      pairs.push({ answer, finding });
    }
  }

  const failures = pairs.filter((pair) => pair.answer.failed === true);
  const healthy = pairs.filter((pair) => pair.answer.failed === false);
  const found = failures.filter((pair) => pair.finding.verdict === "FAILED");
  const marked = found.filter((pair) => pair.finding.firstWrongStep !== null && (pair.answer.step !== null || pair.answer.spanId !== null || pair.answer.stepName !== null));

  // The key does not say how it counts steps. Try each way and keep the one that agrees most.
  const ways: { name: Score["stepsMatched"]; offset: (pair: { answer: Answer; finding: Scored }) => number | null }[] = [
    { name: "by the recorded step number", offset: ({ answer, finding }) => (answer.step === null || finding.firstWrongStep!.recordedIndex === null ? null : finding.firstWrongStep!.recordedIndex - answer.step) },
    { name: "counting from 1", offset: ({ answer, finding }) => (answer.step === null ? null : finding.firstWrongStep!.position - answer.step) },
    { name: "counting from 0", offset: ({ answer, finding }) => (answer.step === null ? null : finding.firstWrongStep!.position - 1 - answer.step) },
    { name: "by span id", offset: ({ answer, finding }) => (answer.spanId === null ? null : finding.firstWrongStep!.spanId === answer.spanId ? 0 : 99) },
    { name: "by step name", offset: ({ answer, finding }) => (answer.stepName === null ? null : finding.firstWrongStep!.name === answer.stepName ? 0 : 99) }
  ];
  let best: { name: Score["stepsMatched"]; exact: number; near: number } = { name: "not at all", exact: -1, near: 0 };
  for (const way of ways) {
    const offsets = marked.map(way.offset).filter((offset): offset is number => offset !== null);
    if (offsets.length === 0) continue;
    const exact = offsets.filter((offset) => offset === 0).length;
    if (exact > best.exact) best = { name: way.name, exact, near: offsets.filter((offset) => Math.abs(offset) <= 1).length };
  }

  return {
    matched: pairs.length,
    answersWithoutRun,
    runsWithoutAnswer: findings.length - used.size,
    failures: failures.length,
    healthy: healthy.length,
    found: found.length,
    foundCountingUnsure: failures.filter((pair) => pair.finding.verdict !== "CLEAN").length,
    missed: failures.filter((pair) => pair.finding.verdict !== "FAILED").map((pair) => pair.finding.runId),
    falseAlarms: healthy.filter((pair) => pair.finding.verdict === "FAILED").map((pair) => pair.finding.runId),
    unsureOnHealthy: healthy.filter((pair) => pair.finding.verdict === "UNSURE").length,
    stepsMarked: marked.length,
    rightStep: Math.max(best.exact, 0),
    withinOneStep: best.near,
    stepsMatched: best.name
  };
};

/** The score in a few plain lines. */
export const scoreLines = (score: Score): string[] => {
  const lines = [
    `${score.matched} runs have an answer.` +
      (score.answersWithoutRun.length > 0 ? ` ${score.answersWithoutRun.length} answers name a run that was not checked.` : "") +
      (score.runsWithoutAnswer > 0 ? ` ${score.runsWithoutAnswer} checked runs have no answer.` : ""),
    `Failures found: ${score.found} of ${score.failures}` + (score.foundCountingUnsure > score.found ? ` (${score.foundCountingUnsure} if the runs marked unsure are counted).` : "."),
    `False alarms: ${score.falseAlarms.length} of ${score.healthy} healthy runs` + (score.unsureOnHealthy > 0 ? `, and ${score.unsureOnHealthy} more marked unsure.` : ".")
  ];
  if (score.stepsMarked > 0) lines.push(`Right step: ${score.rightStep} of the ${score.stepsMarked} found failures whose step the key marks (${score.withinOneStep} within one step). Steps matched ${score.stepsMatched}.`);
  if (score.missed.length > 0) lines.push(`Missed: ${score.missed.join(", ")}`);
  if (score.falseAlarms.length > 0) lines.push(`False alarms: ${score.falseAlarms.join(", ")}`);
  return lines;
};
