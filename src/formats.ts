import { createHash } from "node:crypto";
import { bareName, changesSomething, opensOnly } from "./signals.ts";
import type { SpanInput } from "./types.ts";

/**
 * Answer fields found beside a run in the input (which step was wrong, did it pass).
 * They are kept out of TrajectDB and out of everything the checker reads. Only the
 * benchmarks use them, to score the checker afterwards.
 */
export interface Label {
  failed?: boolean;
  /** The labelled wrong step, as an index into the run's own list, counted from 0. */
  stepIndex?: number;
  actor?: string;
  reason?: string;
}

export interface Converted {
  /** What the input was recognised as. */
  format: "trajectdb-spans" | "otlp" | "run-list";
  /** Spans to write through TrajectDB's batch endpoint. */
  spans: SpanInput[];
  /** OpenTelemetry bodies to forward unchanged. */
  otlp: unknown[];
  runIds: string[];
  labels: Map<string, Label>;
  /**
   * For runs that came as a list: run id to the id of the run's root span. The root's id is made from
   * the run's id and its content, so the same run always gets the same one and another run that a
   * second file gives the same id never does. Empty for spans, which carry ids made by their recorder.
   */
  roots: Map<string, string>;
  /** For runs that came as a list: run id to the id the file gave the run, where the two differ (case/01 is stored as case-01). */
  given: Map<string, string>;
  /** Items of a list of runs that are not runs Firstfault can read (no list of steps under a known name), left out. */
  skipped: number;
  /** Runs left out because the same run, same id and same steps, was already in the input. */
  repeated: number;
  /** Runs given as a list in which a tool's reply stands before the call that asked for it: the list is not in the order things happened. */
  outOfOrder?: number;
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const text = (value: unknown): string => {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  return JSON.stringify(value);
};

const firstText = (item: Json, keys: string[]): string => {
  for (const key of keys) {
    const value = item[key];
    if (typeof value === "string" && value.trim() !== "") return value;
    if (typeof value === "number") return String(value);
  }
  return "";
};

const shortHash = (value: string, length = 16): string =>
  createHash("sha1").update(value).digest("hex").slice(0, length);

/** A fixed time to count from, so loading the same run twice writes the same spans. */
const BASE_NS = 1_760_000_000_000_000_000;
const STEP_NS = 1_000_000_000;

const LIST_KEYS = ["history", "messages", "traj", "trajectory", "steps", "events", "turns", "log"];
const WRAPPER_KEYS = ["runs", "traces", "trajectories", "episodes", "data", "items", "records"];
const ID_KEYS = ["trace_id", "run_id", "id", "question_ID", "question_id", "task_id", "episode_id", "name"];
const TASK_KEYS = ["question", "task", "instruction", "prompt", "query", "goal", "input"];
const AGENT_KEYS = ["agent_name", "agent", "system_name", "app"];

/** Fields that hold the answer. Never written to TrajectDB. */
const LABEL_KEYS = new Set([
  "mistake_step", "mistake_agent", "mistake_reason", "ground_truth", "is_correct", "is_corrected",
  "reward", "info", "label", "labels", "expected", "expected_failure", "failure_step", "failed_step",
  "answer_key", "annotation", "annotations", "score", "passed"
]);

const looksLikeSpan = (value: unknown): boolean =>
  isObject(value) && typeof value["trace_id"] === "string" && typeof value["span_id"] === "string";

/** Has a trace id and a span id, in TrajectDB's spelling or OpenTelemetry's. */
const hasSpanIds = (value: Json): boolean =>
  typeof (value["traceId"] ?? value["trace_id"]) === "string" && typeof (value["spanId"] ?? value["span_id"]) === "string";

// A span can carry a list called "events" too. It is still a span, never a run with steps.
const hasStepList = (value: unknown): value is Json =>
  isObject(value) && !hasSpanIds(value) && LIST_KEYS.some((key) => Array.isArray(value[key]));

// ── OpenTelemetry in its other spellings ─────────────────────────────────────
// TrajectDB reads OpenTelemetry JSON with camelCase names ({"resourceSpans": [...]}). Files also come
// with the protobuf names (resource_spans, trace_id), as one export per line, or as a bare list of
// spans. Those are rewritten to the one shape TrajectDB reads. Nothing in them is judged here.

const OTLP_LISTS = ["resourceSpans", "resource_spans", "batches"];
const isOtlpBody = (value: unknown): value is Json => isObject(value) && OTLP_LISTS.some((key) => Array.isArray(value[key]));

/** A span in OpenTelemetry's field names, as opposed to TrajectDB's own (start_ns, attributes as an object). */
const isOtelSpan = (value: unknown): value is Json => {
  if (!isObject(value) || !hasSpanIds(value)) return false;
  if (typeof value["traceId"] === "string") return true;
  if ("start_ns" in value || "end_ns" in value) return false;
  return ["start_time_unix_nano", "end_time_unix_nano", "start_time", "end_time"].some((key) => key in value) ||
    Array.isArray(value["attributes"]) || isObject(value["status"]);
};

const camel = (key: string): string => key.replace(/_([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());
const camelKeys = (item: Json): Json => Object.fromEntries(Object.entries(item).map(([key, value]) => [camel(key), value]));

const anyValue = (value: unknown): Json | null => {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { boolValue: value };
  if (typeof value === "number") return Number.isInteger(value) ? { intValue: String(value) } : { doubleValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(anyValue).filter((item) => item !== null) } };
  return { stringValue: JSON.stringify(value) };
};

const otlpValue = (value: unknown): unknown => {
  if (!isObject(value)) return value;
  const out: Json = {};
  for (const [key, inner] of Object.entries(value)) {
    const name = camel(key);
    if (name === "arrayValue" && isObject(inner)) out[name] = { values: ((inner["values"] as unknown[] | undefined) ?? []).map(otlpValue) };
    else if (name === "kvlistValue" && isObject(inner)) out[name] = { values: attributeList(inner["values"]) };
    else out[name] = inner;
  }
  return out;
};

/** Attributes as OpenTelemetry's list of {key, value}, whether they came that way or as a plain object. */
function attributeList(attributes: unknown): Json[] {
  if (Array.isArray(attributes)) return attributes.filter(isObject).map((item) => ({ key: text(item["key"]), value: otlpValue(item["value"]) }));
  if (!isObject(attributes)) return [];
  const list: Json[] = [];
  for (const [key, value] of Object.entries(attributes)) {
    const converted = anyValue(value);
    if (converted) list.push({ key, value: converted });
  }
  return list;
}

/** A time as nanoseconds since 1970: from a date in text, or from a number whose size says seconds, milliseconds, microseconds or nanoseconds. */
const nanos = (value: unknown): string | undefined => {
  if (typeof value === "string" && !/^\d+(\.\d+)?$/.test(value.trim())) {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? undefined : (BigInt(ms) * 1_000_000n).toString();
  }
  const number = Number(value);
  if (value === null || value === undefined || value === "" || !Number.isFinite(number) || number <= 0) return undefined;
  if (number < 1e11) return BigInt(Math.round(number * 1e9)).toString();
  const whole = BigInt(typeof value === "string" ? value.trim().split(".")[0]! : Math.round(number));
  return (number < 1e14 ? whole * 1_000_000n : number < 1e17 ? whole * 1_000n : whole).toString();
};

const STATUS_CODES: Record<string, number> = { unset: 0, ok: 1, error: 2, status_code_unset: 0, status_code_ok: 1, status_code_error: 2 };
const SPAN_KINDS: Record<string, number> = { unspecified: 0, internal: 1, server: 2, client: 3, producer: 4, consumer: 5 };

/** One span, rewritten to OpenTelemetry's JSON names. Its content is passed on untouched. */
const otlpSpan = (span: Json): Json => {
  const out = camelKeys(span);
  const parent = out["parentSpanId"] ?? out["parentId"];
  delete out["parentId"];
  if (typeof parent === "string" && parent !== "") out["parentSpanId"] = parent;
  else delete out["parentSpanId"];

  const start = out["startTimeUnixNano"] ?? nanos(out["startTime"] ?? out["startTimestamp"] ?? out["timestamp"]);
  const end = out["endTimeUnixNano"] ?? nanos(out["endTime"] ?? out["endTimestamp"]);
  if (start !== undefined) out["startTimeUnixNano"] = start;
  if (end !== undefined) out["endTimeUnixNano"] = end;

  const attributes = attributeList(out["attributes"]);
  const status = isObject(out["status"]) ? camelKeys(out["status"]) : {};
  const code = isObject(out["status"]) ? status["code"] : (out["status"] ?? out["statusCode"]);
  if (typeof code === "string") status["code"] = STATUS_CODES[code.toLowerCase()] ?? 0;
  else if (typeof code === "number") status["code"] = code;
  if (typeof out["statusMessage"] === "string" && status["message"] === undefined) status["message"] = out["statusMessage"];
  if (Object.keys(status).length > 0) out["status"] = status;
  else delete out["status"];
  delete out["statusCode"];
  delete out["statusMessage"];

  if (typeof out["kind"] === "string") {
    const kind = SPAN_KINDS[out["kind"].toLowerCase().replace(/^span_kind_/, "")];
    // A kind that is not one of OpenTelemetry's five is somebody's own label: keep it as an attribute.
    if (kind === undefined) attributes.push({ key: "span.kind", value: { stringValue: out["kind"] } });
    if (kind === undefined) delete out["kind"];
    else out["kind"] = kind;
  }
  out["attributes"] = attributes;
  if (Array.isArray(out["events"])) {
    out["events"] = out["events"].filter(isObject).map((event) => {
      const item = camelKeys(event);
      const at = item["timeUnixNano"] ?? nanos(item["time"] ?? item["timestamp"]);
      if (at !== undefined) item["timeUnixNano"] = at;
      item["attributes"] = attributeList(item["attributes"]);
      return item;
    });
  }
  delete out["resource"];
  return out;
};

/** A whole export, rewritten to the names TrajectDB reads. */
const otlpBody = (body: Json): Json => {
  const resources = (body["resourceSpans"] ?? body["resource_spans"] ?? body["batches"]) as unknown[];
  return {
    resourceSpans: resources.filter(isObject).map((entry) => {
      const resource = isObject(entry["resource"]) ? entry["resource"] : {};
      const scopes = (entry["scopeSpans"] ?? entry["scope_spans"] ?? entry["instrumentationLibrarySpans"] ?? entry["instrumentation_library_spans"] ?? []) as unknown[];
      return {
        resource: { ...resource, attributes: attributeList(resource["attributes"]) },
        scopeSpans: scopes.filter(isObject).map((scope) => ({
          ...(isObject(scope["scope"]) ? { scope: scope["scope"] } : {}),
          spans: ((scope["spans"] as unknown[] | undefined) ?? []).filter(isObject).map(otlpSpan)
        }))
      };
    })
  };
};

/** A bare list of OpenTelemetry spans, wrapped as one export. Spans that name their own resource are grouped by it. */
const wrapSpans = (spans: Json[]): Json => {
  const groups = new Map<string, { attributes: Json[]; spans: Json[] }>();
  for (const span of spans) {
    const resource = isObject(span["resource"]) ? (span["resource"]["attributes"] ?? span["resource"]) : (span["resourceAttributes"] ?? span["resource_attributes"]);
    const attributes = attributeList(resource);
    const key = JSON.stringify(attributes);
    if (!groups.has(key)) groups.set(key, { attributes, spans: [] });
    const { resourceAttributes: _a, resource_attributes: _b, ...rest } = span;
    groups.get(key)!.spans.push(otlpSpan(rest));
  }
  return { resourceSpans: [...groups.values()].map((group) => ({ resource: { attributes: group.attributes }, scopeSpans: [{ scope: { name: "firstfault.import" }, spans: group.spans }] })) };
};

const traceIdsOf = (body: Json): string[] => {
  const ids = new Set<string>();
  for (const resource of (body["resourceSpans"] as unknown[] | undefined) ?? []) {
    if (!isObject(resource)) continue;
    for (const scope of (resource["scopeSpans"] as unknown[] | undefined) ?? []) {
      if (!isObject(scope)) continue;
      for (const span of (scope["spans"] as unknown[] | undefined) ?? []) {
        if (isObject(span) && typeof span["traceId"] === "string") ids.add(span["traceId"]);
      }
    }
  }
  return [...ids];
};

/**
 * Parse a file's text as JSON, or as one JSON value per line. A file of lines where a few are not
 * JSON (a recorder that stopped in mid-line) keeps its good lines; `badLines` says which were left out.
 * When most lines are not JSON the file is not this kind of file at all, and that is an error.
 */
export const parseLines = (raw: string): { value: unknown; badLines: number[] } => {
  const trimmed = raw.trim();
  try {
    return { value: JSON.parse(trimmed), badLines: [] };
  } catch {
    const lines = trimmed.split(/\r?\n/).map((line, i) => ({ line, number: i + 1 })).filter(({ line }) => line.trim() !== "");
    const good: unknown[] = [];
    const badLines: number[] = [];
    for (const { line, number } of lines) {
      try {
        good.push(JSON.parse(line));
      } catch {
        badLines.push(number);
      }
    }
    if (lines.length === 0) throw new Error("The file is empty.");
    if (good.length === 0 || badLines.length * 2 > lines.length) {
      throw new Error(lines.length <= 1 || good.length === 0
        ? "The file is not valid JSON, and its lines are not JSON either."
        : `Line ${badLines[0]!} is not JSON, and neither are ${badLines.length - 1} of the other ${lines.length - 1} lines.`);
    }
    return { value: good, badLines };
  }
};

/** The same, for a file that has to be whole: any line that is not JSON is an error. */
export const parseInput = (raw: string): unknown => {
  const { value, badLines } = parseLines(raw);
  if (badLines.length > 0) throw new Error(`Line ${badLines[0]!} is not JSON, and the file as a whole is not JSON either.`);
  return value;
};

const ERROR_STARTS = [
  /^\s*"?error\b/i, /^\s*traceback \(most recent call last\)/i, /^\s*"?exception\b/i, /^\s*"?fatal\b/i,
  // "Failed to save: record locked", "HTTP 500 Internal Server Error", "503 Service Unavailable"
  /^\s*"?(?:request |call |operation )?fail(?:ed|ure)\b(?: to\b|:)/i,
  /^\s*"?HTTP(?:\/\d(?:\.\d)?)?\s+[45]\d\d\b/i,
  /^\s*"?[45]\d\d\s+(?:internal server error|bad gateway|service unavailable|gateway time-?out|bad request|unauthori[sz]ed|forbidden|not found|conflict|too many requests|unprocessable)/i
];

const FAILED_WORD = /^(error|errored|failed|failure|fail)$/i;
/** A change that was turned down, with the verb of a tool whose own job that is: reject_claim answering "rejected" did what it was asked. */
const TURNED_DOWN: Record<string, string> = { rejected: "reject", declined: "decline", denied: "deny", refused: "refuse", aborted: "abort", unsuccessful: "" };
/** What a tool that changes something says it did. `false` under one of these says it did not. */
const DONE_KEYS = ["saved", "sent", "created", "updated", "deleted", "removed", "written", "stored", "applied", "committed", "posted", "submitted", "booked", "paid", "refunded", "issued", "cancelled", "canceled", "delivered", "recorded", "completed", "done"];
/** A state that says the change was not made, in the words of the list above: "not_created", "not sent". */
const NOT_DONE = new RegExp(`^not[_ -]?(?:${DONE_KEYS.join("|")})$`);

/**
 * Does a recorded tool result say the call failed? Deliberately narrow.
 *
 * `changes` is true for a tool that changes something. Only for such a tool do {"status": "failed"}
 * and {"saved": false} count: from a lookup the same words describe the thing looked up (a payment
 * that failed, a draft not yet saved), and the lookup itself worked.
 */
export const resultLooksFailed = (result: string, changes = false, tool = "", args = ""): boolean => {
  const head = result.slice(0, 400);
  const exit = /^\s*exitcode:\s*(-?\d+)/i.exec(head);
  if (exit) return exit[1] !== "0";
  if (ERROR_STARTS.some((pattern) => pattern.test(head))) return true;
  if (head.trimStart().startsWith("{")) {
    try {
      const parsed = JSON.parse(result) as unknown;
      if (isObject(parsed)) {
        const error = parsed["error"];
        if (typeof error === "string" && error.trim() !== "") return true;
        if (isObject(error) || error === true) return true;
        if (parsed["ok"] === false || parsed["success"] === false || parsed["succeeded"] === false || parsed["isError"] === true) return true;
        const errors = parsed["errors"];
        if (Array.isArray(errors) && errors.length > 0) return true;
        // An HTTP status passed on by the tool. A bare "code" needs a message beside it: it could be a product code.
        const http = (value: unknown): boolean => typeof value === "number" && Number.isInteger(value) && value >= 400 && value <= 599;
        if (http(parsed["statusCode"]) || http(parsed["status_code"]) || http(parsed["http_status"]) || http(parsed["status"])) return true;
        if (http(parsed["code"]) && ["message", "error", "detail", "reason"].some((key) => typeof parsed[key] === "string")) return true;
        if (changes) {
          const own = bareName(tool);
          for (const key of ["status", "state", "result", "outcome"]) {
            const word = typeof parsed[key] === "string" ? (parsed[key] as string).trim().toLowerCase() : "";
            if (FAILED_WORD.test(word)) return true;
            if (NOT_DONE.test(word) && !args.toLowerCase().includes(word)) return true;
            const verb = TURNED_DOWN[word];
            // close_case({"outcome": "declined"}) answering "declined" repeats what it was told to set.
            if (verb !== undefined && (verb === "" || !own.startsWith(verb)) && !args.toLowerCase().includes(word)) return true;
          }
          if (DONE_KEYS.some((key) => parsed[key] === false)) return true;
        }
      }
    } catch {
      return false;
    }
  }
  return false;
};

interface ToolCall {
  id: string;
  name: string;
  args: string;
}

const toolCallsOf = (message: Json): ToolCall[] => {
  const calls = message["tool_calls"];
  if (!Array.isArray(calls)) return [];
  const out: ToolCall[] = [];
  for (const call of calls) {
    if (!isObject(call)) continue;
    const fn = isObject(call["function"]) ? call["function"] : call;
    const name = firstText(fn, ["name", "tool", "tool_name"]);
    if (name === "") continue;
    out.push({ id: text(call["id"]), name, args: text(fn["arguments"] ?? fn["args"] ?? fn["input"]) });
  }
  return out;
};

const TOOL_ROLES = new Set(["tool", "function", "tool_result", "observation", "ipython"]);
const TOOL_SPEAKERS = /^(computer_?terminal|code_?executor|terminal|shell|executor)$/i;

/** A run id as TrajectDB can hold it. */
export const safeId = (value: string): string => value.replace(/[^A-Za-z0-9_.:-]+/g, "-").slice(0, 96);

interface RunSpans {
  runId: string;
  /** The id as the file wrote it. */
  givenId: string;
  rootId: string;
  spans: SpanInput[];
  label: Label | null;
}

const labelOf = (run: Json): Label | null => {
  const label: Label = {};
  const step = run["mistake_step"] ?? run["failure_step"] ?? run["failed_step"];
  if (typeof step === "number" || (typeof step === "string" && /^\d+$/.test(step.trim()))) {
    label.stepIndex = Number(step);
    label.failed = true;
  }
  if (typeof run["mistake_agent"] === "string") label.actor = run["mistake_agent"];
  if (typeof run["mistake_reason"] === "string") label.reason = run["mistake_reason"];
  if (typeof run["reward"] === "number") label.failed = run["reward"] < 1;
  if (typeof run["is_correct"] === "boolean") label.failed = !run["is_correct"];
  if (typeof run["passed"] === "boolean") label.failed = !run["passed"];
  return Object.keys(label).length > 0 ? label : null;
};

/** What the run itself reported about how it ended. Answer fields are not read here. */
const declaredOf = (run: Json): "succeeded" | "failed" | "unknown" => {
  const status = firstText(run, ["status", "outcome", "state", "declared"]).toLowerCase();
  if (/^(ok|success|succeeded|completed|done|passed)$/.test(status)) return "succeeded";
  if (/^(error|failed|failure|crashed|aborted|timeout|timed_out)$/.test(status)) return "failed";
  return "unknown";
};

const ORDER_KEYS = ["step", "step_index", "index", "seq", "sequence", "order", "timestamp", "time", "ts", "created_at", "start_time", "started_at"];

const orderValue = (value: unknown): number | null => {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  if (/^-?\d+(\.\d+)?$/.test(value.trim())) return Number(value);
  const time = /^\d{4}-\d{2}-\d{2}/.test(value.trim()) ? Date.parse(value) : NaN;
  return Number.isNaN(time) ? null : time;
};

/**
 * A run's steps in the order they happened. A list is taken to be in order already, unless every
 * item carries a step number or a time and those say otherwise: an export sorted some other way.
 */
const inOrder = (items: unknown[]): unknown[] => {
  for (const key of ORDER_KEYS) {
    const at = items.map((item) => (isObject(item) ? orderValue(item[key]) : null));
    if (items.length < 2 || at.some((value) => value === null)) continue;
    if (at.every((value, i) => i === 0 || (at[i - 1] as number) <= (value as number))) return items;
    return items.map((item, i) => ({ item, at: at[i] as number, i })).sort((a, b) => a.at - b.at || a.i - b.i).map((one) => one.item);
  }
  return items;
};

/** The words in a message whose content is a list of blocks: its text blocks, one per line. */
const blockText = (blocks: unknown[]): string =>
  blocks.map((block) => (typeof block === "string" ? block : isObject(block) && typeof block["text"] === "string" && /^(text|input_text|output_text)?$/.test(text(block["type"])) ? block["text"] : ""))
    .filter((words) => words !== "").join("\n");

const isBlock = (block: unknown, type: string): block is Json => isObject(block) && block["type"] === type;

/**
 * Messages whose content is a list of blocks, with a tool call as a "tool_use" block in the
 * assistant's message and its reply as a "tool_result" block in the user message after it, are
 * rewritten as the same messages with tool_calls and one tool message for each reply, so that every
 * call and every reply is a step. The same is done for messages made of "parts": a functionCall, a
 * functionResponse, or the words of the message as text. Each item keeps the number of the message
 * it came from. A list with no such content comes back as it is.
 */
export const withBlocks = (items: unknown[]): { item: unknown; from: number }[] => {
  const out: { item: unknown; from: number }[] = [];
  items.forEach((raw, from) => {
    const content = isObject(raw) ? raw["content"] : undefined;
    const parts = isObject(raw) && content === undefined && Array.isArray(raw["parts"]) ? (raw["parts"] as unknown[]).filter(isObject) : [];
    const words = parts.map((part) => (typeof part["text"] === "string" ? part["text"] : "")).filter((one) => one !== "").join("\n");
    // A message of text parts only (what the user said, what the agent answered) is read too.
    if (isObject(raw) && (words !== "" || parts.some((part) => isObject(part["functionCall"]) || isObject(part["functionResponse"])))) {
      for (const part of parts) {
        const reply = part["functionResponse"];
        if (isObject(reply)) out.push({ item: { role: "tool", name: text(reply["name"]), content: text(reply["response"]) }, from });
      }
      const asked = parts.map((part) => part["functionCall"]).filter(isObject);
      if (asked.length > 0) out.push({ item: { ...raw, content: words, tool_calls: asked.map((call) => ({ function: { name: text(call["name"]), arguments: text(call["args"]) } })) }, from });
      else if (words !== "") out.push({ item: { ...raw, content: words }, from });
      return;
    }
    if (!isObject(raw) || !Array.isArray(content) || !content.some((block) => isObject(block) && typeof block["type"] === "string")) {
      out.push({ item: raw, from });
      return;
    }
    const said = blockText(content);
    const replies = content.filter((block) => isBlock(block, "tool_result")) as Json[];
    const calls = content.filter((block) => isBlock(block, "tool_use") || isBlock(block, "server_tool_use")) as Json[];
    for (const reply of replies) {
      const inner = reply["content"];
      out.push({
        item: {
          role: "tool",
          tool_call_id: text(reply["tool_use_id"]),
          content: Array.isArray(inner) ? blockText(inner) || JSON.stringify(inner) : text(inner),
          ...(reply["is_error"] === true ? { status: "error" } : {})
        },
        from
      });
    }
    if (calls.length > 0) {
      out.push({ item: { ...raw, content: said, tool_calls: calls.map((call) => ({ id: text(call["id"]), function: { name: text(call["name"]), arguments: text(call["input"]) } })) }, from });
    } else if (said !== "" || replies.length === 0) {
      out.push({ item: { ...raw, content: said }, from });
    }
  });
  return out;
};

/** Turn one run written as a list of messages or steps into spans: one list item, one step. */
/** True when a list of messages holds a tool's reply before the call it answers, going by the call ids. */
export const replyBeforeCall = (items: unknown[]): boolean => {
  const asked = new Set<string>();
  const answered = new Set<string>();
  for (const raw of items) {
    if (!isObject(raw)) continue;
    const calls = Array.isArray(raw["tool_calls"]) ? (raw["tool_calls"] as unknown[]) : [];
    for (const call of calls) {
      const id = isObject(call) && typeof call["id"] === "string" ? call["id"] : "";
      if (id === "") continue;
      if (answered.has(id)) return true;
      asked.add(id);
    }
    const reply = typeof raw["tool_call_id"] === "string" ? raw["tool_call_id"] : "";
    if (reply !== "" && !asked.has(reply)) answered.add(reply);
  }
  return false;
};

const runToSpans = (run: Json, used: Map<string, string>, projectId: string): RunSpans | null => {
  const listKey = LIST_KEYS.find((key) => Array.isArray(run[key])) as string;
  const listed = inOrder(run[listKey] as unknown[]);
  // The agent's instructions, when the run keeps them beside its messages and not among them.
  const beside = run["system"];
  const lead = typeof beside === "string" ? beside : Array.isArray(beside) ? blockText(beside) : "";
  const hasSystem = listed.some((item) => isObject(item) && firstText(item, ["role", "type", "kind"]).toLowerCase() === "system");
  const expanded = withBlocks(listed);
  const entries = lead.trim() !== "" && !hasSystem ? [{ item: { role: "system", content: lead }, from: -1 }, ...expanded] : expanded;
  const items = entries.map((entry) => entry.item);
  const agent = firstText(run, AGENT_KEYS) || "agent";
  // What the run is, whatever it is called: who ran, and every step word for word.
  const print = shortHash(JSON.stringify([agent, entries.length === listed.length ? listed : items]), 12);

  // A list gives its runs whatever ids it likes ("1", "run-3"), and the next file can give the same
  // id to another run. Span ids and times are therefore made from the id and the content together:
  // the same run writes the same spans wherever it stands in a file, and two runs never share one.
  const givenId = firstText(run, ID_KEYS);
  let runId = safeId(givenId);
  if (runId !== "" && run["trial"] !== undefined) runId = `${runId}-t${text(run["trial"])}`;
  if (runId === "") {
    runId = `run-${print}`;
    for (let copy = 2; used.has(runId); copy++) runId = `run-${print}-${copy}`;
  } else if (used.get(runId) === print) {
    return null; // the same run, listed twice
  } else if (used.has(runId)) {
    runId = `${runId}~${print.slice(0, 6)}`; // another run under the same id
    if (used.has(runId)) return null;
  }
  used.set(runId, print);

  const declared = declaredOf(run);
  const rootId = shortHash(`${runId}:${print}:root`);
  const start = BASE_NS + (parseInt(shortHash(`${runId}:${print}:start`, 8), 16) % 100_000) * 1000 * STEP_NS;
  let task = firstText(run, TASK_KEYS);

  const USER_NAMES = /^(user|human|customer|client|end[ _-]?user|user[ _-]?proxy)$/i;
  const pending = new Map<string, ToolCall>();
  let lastCalls: ToolCall[] = [];
  const steps: SpanInput[] = [];

  items.forEach((raw, i) => {
    const item: Json = isObject(raw) ? raw : { content: text(raw) };
    const role = firstText(item, ["role", "type", "kind"]).toLowerCase();
    const speaker = firstText(item, ["name", "agent", "speaker", "role"]) || "unknown";
    const content = text(item["content"] ?? item["text"] ?? item["message"] ?? item["thought"] ?? "");
    const base: SpanInput = {
      trace_id: runId,
      span_id: shortHash(`${runId}:${print}:${i}`),
      parent_span_id: rootId,
      project_id: projectId,
      agent_name: speaker,
      name: speaker,
      kind: "LLM",
      status: "OK",
      step_index: Math.max(0, entries[i]!.from),
      start_ns: start + (i + 1) * STEP_NS,
      end_ns: start + (i + 1) * STEP_NS + STEP_NS / 2
    };

    const explicitTool = firstText(item, ["tool_name", "tool", "action"]);
    const callId = text(item["tool_call_id"]);
    const isToolResult =
      TOOL_ROLES.has(role) || callId !== "" || TOOL_SPEAKERS.test(speaker) || /^\s*exitcode:\s*-?\d+/i.test(content);

    if (isToolResult || (explicitTool !== "" && (item["result"] !== undefined || item["output"] !== undefined || item["observation"] !== undefined))) {
      const call = (callId !== "" ? pending.get(callId) : undefined) ?? lastCalls.shift();
      const toolName = explicitTool || call?.name || (TOOL_ROLES.has(role) ? firstText(item, ["name"]) : "") || speaker;
      const result = content || text(item["result"] ?? item["output"] ?? item["observation"]);
      const args = text(item["args"] ?? item["arguments"] ?? item["input"]) || call?.args || "";
      const recordedStatus = firstText(item, ["status"]).toLowerCase();
      const recordedError = text(item["error"]);
      const failed = recordedStatus === "error" || recordedStatus === "failed" || recordedError !== "" ||
        item["ok"] === false || resultLooksFailed(result, changesSomething(toolName) && !opensOnly(toolName), toolName, args);
      steps.push({
        ...base,
        kind: "TOOL",
        name: toolName,
        tool_name: toolName,
        tool_args: args,
        tool_result: result,
        status: failed ? "ERROR" : "OK",
        ...(failed ? { status_message: (recordedError || result).slice(0, 300) } : {})
      });
      return;
    }

    if (role === "system") {
      steps.push({ ...base, kind: "CUSTOM", name: "system", agent_name: "system", output_text: content });
      return;
    }
    // In group-chat logs every turn can carry role "user" with the speaking agent's name;
    // only an unnamed turn, or one named like a person, is the user talking.
    const named = firstText(item, ["name", "agent", "speaker"]);
    if ((role === "user" || role === "human") && (named === "" || USER_NAMES.test(named))) {
      if (task === "") task = content;
      steps.push({ ...base, kind: "CUSTOM", name: "user", agent_name: speaker === "user" || speaker === "human" ? "user" : speaker, output_text: content });
      return;
    }

    const calls = toolCallsOf(item);
    for (const call of calls) if (call.id !== "") pending.set(call.id, call);
    lastCalls = calls.filter((call) => call.id === "");
    steps.push({
      ...base,
      output_text: content,
      ...(calls.length > 0 ? { tool_args: JSON.stringify(calls.map((call) => ({ name: call.name, arguments: call.args }))) } : {}),
      ...(explicitTool !== "" ? { kind: "TOOL", name: explicitTool, tool_name: explicitTool, tool_args: text(item["args"] ?? item["arguments"] ?? item["input"]) } : {})
    });
  });

  const root: SpanInput = {
    trace_id: runId,
    span_id: rootId,
    project_id: projectId,
    agent_name: agent,
    name: `${agent}.run`,
    kind: "AGENT",
    status: declared === "failed" ? "ERROR" : declared === "succeeded" ? "OK" : "UNSET",
    start_ns: start,
    end_ns: start + (items.length + 1) * STEP_NS,
    ...(task !== "" ? { input_messages: [{ role: "user", content: task }] } : {}),
    attributes: { "firstfault.declared": declared, "firstfault.converted_from": listKey, "firstfault.content": print }
  };

  return { runId, givenId, rootId, spans: [root, ...steps], label: labelOf(run) };
};

/**
 * Recognise recorded runs in any of the shapes Firstfault reads and turn them into
 * something TrajectDB can ingest. Spans that are already TrajectDB or OpenTelemetry
 * spans go through unchanged.
 */
export const convert = (input: unknown, projectId = "firstfault"): Converted => {
  const labels = new Map<string, Label>();

  // OpenTelemetry: one export, or one export per line. The standard spelling is forwarded as it is.
  const bodies = isOtlpBody(input) ? [input] : Array.isArray(input) && input.length > 0 && input.every(isOtlpBody) ? (input as Json[]) : null;
  if (bodies) {
    const otlp = bodies.map((body) => (Array.isArray(body["resourceSpans"]) ? body : otlpBody(body)));
    return { format: "otlp", spans: [], otlp, runIds: [...new Set(otlp.flatMap(traceIdsOf))], labels, roots: new Map(), given: new Map(), skipped: 0, repeated: 0 };
  }

  let list: unknown[] | null = null;
  if (Array.isArray(input)) list = input;
  else if (isObject(input)) {
    if (hasSpanIds(input)) list = [input]; // a file holding a single span
    else if (Array.isArray(input["spans"])) list = input["spans"] as unknown[];
    else if (Array.isArray(input["rows"]) && (input["rows"] as unknown[]).some(looksLikeSpan)) list = input["rows"] as unknown[];
    else {
      const wrapper = WRAPPER_KEYS.find((key) => Array.isArray(input[key]));
      if (wrapper) list = input[wrapper] as unknown[];
      else if (hasStepList(input)) list = [input];
    }
  }
  if (list === null || list.length === 0) {
    throw new Error(
      "No runs recognised. Firstfault reads TrajectDB spans ({\"spans\": [...]} or one span per line), " +
        "OpenTelemetry JSON (an export, one export per line, or a list of spans), or a list of runs where each run has a list of " +
        `steps under one of: ${LIST_KEYS.join(", ")}.`
    );
  }

  // Traces that each hold their spans: take the spans, and hand the trace's id down to any span without one.
  if (list.some((item) => isObject(item) && Array.isArray(item["spans"]))) {
    list = list.flatMap((item) => {
      if (!isObject(item) || !Array.isArray(item["spans"])) return [item];
      const traceId = item["traceId"] ?? item["trace_id"] ?? item["traceID"] ?? item["id"];
      return (item["spans"] as unknown[]).map((span) =>
        isObject(span) && span["traceId"] === undefined && span["trace_id"] === undefined && typeof traceId === "string" ? { ...span, traceId } : span);
    });
  }

  if (list.every(isOtelSpan)) {
    const body = wrapSpans(list as Json[]);
    return { format: "otlp", spans: [], otlp: [body], runIds: traceIdsOf(body), labels, roots: new Map(), given: new Map(), skipped: 0, repeated: 0 };
  }

  if (list.every(looksLikeSpan)) {
    const spans = list as SpanInput[];
    return { format: "trajectdb-spans", spans, otlp: [], runIds: [...new Set(spans.map((span) => span.trace_id))], labels, roots: new Map(), given: new Map(), skipped: 0, repeated: 0 };
  }

  const runs = list.filter(hasStepList);
  if (runs.length === 0) {
    throw new Error(`The file is a list, but its items are neither spans nor runs with one of: ${LIST_KEYS.join(", ")}.`);
  }
  const used = new Map<string, string>();
  const spans: SpanInput[] = [];
  const runIds: string[] = [];
  const roots = new Map<string, string>();
  const given = new Map<string, string>();
  let repeated = 0;
  let outOfOrder = 0;
  for (const run of runs) {
    const converted = runToSpans(run, used, projectId);
    if (converted === null) {
      repeated++;
      continue;
    }
    const listed = isObject(run) ? LIST_KEYS.map((key) => run[key]).find(Array.isArray) : undefined;
    // Counted on the list as it is read: one with step numbers or times has been put in their order by now.
    if (Array.isArray(listed) && replyBeforeCall(withBlocks(inOrder(listed)).map((entry) => entry.item))) outOfOrder++;
    spans.push(...converted.spans);
    runIds.push(converted.runId);
    roots.set(converted.runId, converted.rootId);
    if (converted.givenId !== "" && converted.givenId !== converted.runId) given.set(converted.runId, converted.givenId);
    if (converted.label) labels.set(converted.runId, converted.label);
  }
  return { format: "run-list", spans, otlp: [], runIds, labels, roots, given, skipped: list.length - runs.length, repeated, ...(outOfOrder > 0 ? { outOfOrder } : {}) };
};

/** The attributes TrajectDB reads a project's name from, on an OpenTelemetry resource. */
const PROJECT_KEYS = new Set(["project_id", "project.id"]);

/**
 * Put runs that came as spans under a project, so `check --project <name>` finds them again. A list
 * of runs was given its project when it was converted. Spans keep the project their recorder named
 * and get this one only when they name none, unless the name was asked for with the file: then it
 * is used for every run in the file.
 */
export const underProject = (converted: Converted, project: string, asked: boolean): Converted => {
  if (converted.format === "run-list") return converted;
  const resourceUnder = (entry: unknown): unknown => {
    if (!isObject(entry)) return entry;
    const resource = isObject(entry["resource"]) ? entry["resource"] : {};
    const attributes = Array.isArray(resource["attributes"]) ? (resource["attributes"] as unknown[]) : [];
    const named = attributes.some((one) => isObject(one) && PROJECT_KEYS.has(String(one["key"])));
    if (named && !asked) return entry;
    return {
      ...entry,
      resource: { ...resource, attributes: [...attributes.filter((one) => !(isObject(one) && PROJECT_KEYS.has(String(one["key"])))), { key: "project.id", value: { stringValue: project } }] }
    };
  };
  return {
    ...converted,
    spans: converted.spans.map((span) => (asked || !span.project_id ? { ...span, project_id: project } : span)),
    otlp: converted.otlp.map((body) => (isObject(body) && Array.isArray(body["resourceSpans"]) ? { ...body, resourceSpans: (body["resourceSpans"] as unknown[]).map(resourceUnder) } : body))
  };
};

/** Field names that hold answers, for tests that check none of them reach TrajectDB. */
export const labelFieldNames = (): string[] => [...LABEL_KEYS];
