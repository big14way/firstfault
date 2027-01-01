import { resultLooksFailed } from "./formats.ts";
import { changesSomething } from "./signals.ts";
import { lit, type TrajectDb } from "./trajectdb.ts";
import type { Run, Step } from "./types.ts";

type Row = Record<string, unknown>;

const str = (value: unknown): string => (typeof value === "string" ? value : value === null || value === undefined ? "" : String(value));

const attrs = (row: Row): Record<string, unknown> => {
  const value = row["attributes"];
  if (typeof value === "object" && value !== null) return value as Record<string, unknown>;
  if (typeof value === "string" && value.startsWith("{")) {
    try {
      return JSON.parse(value) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return {};
};

const num = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
};

/** Spans that hold other steps instead of being one. */
const CONTAINER_KINDS = new Set(["AGENT", "CHAIN"]);

const SPAN_COLUMNS =
  "trace_id, span_id, parent_span_id, kind, name, agent_name, tool_name, status, status_message, " +
  "step_index, start_ns, end_ns, tool_args, tool_result, output_text, input_text, attributes";

export const spansQuery = (runIds: string[]): string =>
  `SELECT ${SPAN_COLUMNS} FROM spans WHERE trace_id IN (${runIds.map(lit).join(", ")}) ORDER BY trace_id, start_ns`;

/**
 * A model turn is recorded as a list of messages made of parts (OpenTelemetry GenAI), or as one
 * chat message with its tool calls (the shape Future AGI's platform receives). Pull the words and
 * the tool calls out of it; anything else is returned as it is.
 */
/** The user's words among the messages a model step was sent: every turn of theirs, not only the first. */
const userWordsIn = (a: Record<string, unknown>): string => {
  const words: string[] = [];
  const raw = str(a["gen_ai.input.messages"]);
  if (raw.startsWith("[{")) {
    try {
      for (const message of JSON.parse(raw) as { role?: unknown; parts?: unknown; content?: unknown }[]) {
        if (message.role !== "user") continue;
        if (typeof message.content === "string" && message.content !== "") words.push(message.content);
        if (Array.isArray(message.parts)) {
          for (const part of message.parts as Record<string, unknown>[]) if (part["type"] === "text" && typeof part["content"] === "string" && part["content"] !== "") words.push(part["content"]);
        }
      }
    } catch {
      return "";
    }
  }
  for (let i = 0; i < 200 && a[`llm.input_messages.${i}.message.role`] !== undefined; i++) {
    if (str(a[`llm.input_messages.${i}.message.role`]) === "user" && str(a[`llm.input_messages.${i}.message.content`]) !== "") words.push(str(a[`llm.input_messages.${i}.message.content`]));
  }
  return words.join("\n");
};

const readMessages = (raw: string): { text: string; calls: string } | null => {
  const list = raw.startsWith("[{");
  if (!list && !(raw.startsWith("{") && raw.includes('"role"'))) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    const messages = (list ? parsed : [parsed]) as { role?: unknown; parts?: unknown; content?: unknown; tool_calls?: unknown }[];
    const words: string[] = [];
    const calls: { name: unknown; arguments: unknown }[] = [];
    for (const message of messages) {
      if (typeof message.content === "string" && message.content !== "") words.push(message.content);
      if (Array.isArray(message.tool_calls)) {
        for (const call of message.tool_calls as Record<string, unknown>[]) {
          const fn = (typeof call["function"] === "object" && call["function"] !== null ? call["function"] : call) as Record<string, unknown>;
          calls.push({ name: fn["name"], arguments: fn["arguments"] });
        }
      }
      if (!Array.isArray(message.parts)) continue;
      for (const part of message.parts as Record<string, unknown>[]) {
        if (part["type"] === "text" && typeof part["content"] === "string" && part["content"] !== "") words.push(part["content"]);
        if (part["type"] === "tool_call") calls.push({ name: part["name"], arguments: part["arguments"] });
      }
    }
    return { text: words.join("\n"), calls: calls.length > 0 ? JSON.stringify(calls) : "" };
  } catch {
    return null;
  }
};

/** A status message that says nothing but that the call failed. */
const ONLY_SAYS_FAILED = /^(?:error|errored|failed|failure|exception)[.!]?$/i;

/** A tool result recorded as a bare JSON string, without its quotes. */
const unquoted = (value: string): string => {
  if (value.startsWith('"') && value.endsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(value);
      if (typeof parsed === "string") return parsed;
    } catch {
      // keep it as it is
    }
  }
  return value;
};

/** Build one Run from the spans TrajectDB holds for it. */
export const buildRun = (runId: string, rows: Row[], anomalies: string[]): Run => {
  const hasChild = new Set(rows.map((row) => str(row["parent_span_id"])).filter((id) => id !== ""));
  const containers = rows.filter((row) => {
    const kind = str(row["kind"]).toUpperCase();
    if (!CONTAINER_KINDS.has(kind)) return false;
    // An agent span is a step of its own only when it is a leaf that recorded something.
    const isLeaf = !hasChild.has(str(row["span_id"]));
    const recorded = str(row["output_text"]) !== "" || str(row["tool_result"]) !== "";
    return !(isLeaf && recorded && str(row["parent_span_id"]) !== "");
  });
  const containerIds = new Set(containers.map((row) => str(row["span_id"])));
  // Runtime bookkeeping (checkpoints, contract checks) is not something the agent did.
  // The platform shape records it as CHAIN spans that carry the runtime's own record as output.
  const bookkeeping = (row: Row): boolean =>
    attrs(row)["omega.event.kind"] !== undefined && str(row["tool_name"]) === "" &&
    (str(row["kind"]).toUpperCase() === "CHAIN" ||
      (str(row["output_text"]) === "" && str(row["tool_result"]) === "" && str(row["tool_args"]) === ""));
  const stepRows = rows.filter((row) => !containerIds.has(str(row["span_id"])) && !bookkeeping(row));

  const anyOmegaIndex = stepRows.some((row) => num(attrs(row)["omega.step_index"]) !== null);
  const anyStepIndex = stepRows.some((row) => (num(row["step_index"]) ?? 0) > 0);
  const recordedIndexOf = (row: Row): number | null => {
    if (anyOmegaIndex) return num(attrs(row)["omega.step_index"]);
    if (anyStepIndex) return num(row["step_index"]);
    return null;
  };

  // Clocks that tick in milliseconds give a model turn and the tool call it asked for the same
  // start. The turn had ended before the call began, so the earlier end goes first; if that ties
  // too, the turn that names the call's id goes before the call.
  const asksFor = (turn: Row, call: Row): boolean => {
    if (str(turn["kind"]).toUpperCase() !== "LLM" || str(call["tool_name"]) === "") return false;
    const id = str(attrs(call)["gen_ai.tool.call.id"]) || str(attrs(call)["omega.tool.call_id"]);
    return id !== "" && str(turn["output_text"]).includes(`"${id}"`);
  };
  const ordered = [...stepRows].sort((a, b) => {
    const byTime = (num(a["start_ns"]) ?? 0) - (num(b["start_ns"]) ?? 0);
    if (byTime !== 0) return byTime;
    // Only between a turn and a call: calls issued together keep the order they were issued in.
    const turnAndCall = (str(a["kind"]).toUpperCase() === "LLM") !== (str(b["kind"]).toUpperCase() === "LLM");
    const byEnd = (num(a["end_ns"]) ?? 0) - (num(b["end_ns"]) ?? 0);
    if (turnAndCall && byEnd !== 0 && num(a["end_ns"]) !== null && num(b["end_ns"]) !== null) return byEnd;
    if (asksFor(a, b)) return -1;
    if (asksFor(b, a)) return 1;
    const byIndex = (recordedIndexOf(a) ?? 0) - (recordedIndexOf(b) ?? 0);
    if (byIndex !== 0) return byIndex;
    return str(a["span_id"]).localeCompare(str(b["span_id"]));
  });

  // Tool calls issued in one model turn belong together: none of them could have waited
  // for another's result. Where the model's turns are recorded, calls with no turn between
  // them are one batch; where only tool calls are recorded, calls started within 25 ms are.
  const ACTION_KINDS = new Set(["TOOL", "MCP", "RETRIEVER"]);
  const kindOf = (row: Row): string => str(row["kind"]).toUpperCase() || "CUSTOM";
  const turnsRecorded = ordered.some((row) => !ACTION_KINDS.has(kindOf(row)));
  const batches: number[] = [];
  ordered.forEach((row, i) => {
    const previous = ordered[i - 1];
    const together = previous !== undefined && ACTION_KINDS.has(kindOf(row)) && ACTION_KINDS.has(kindOf(previous)) &&
      (turnsRecorded || Math.abs((num(row["start_ns"]) ?? 0) - (num(previous["start_ns"]) ?? 0)) <= 25_000_000);
    batches.push(together ? batches[i - 1]! : (batches[i - 1] ?? 0) + 1);
  });

  // Some recorders put the service or project name on every step and the agent's own name only
  // on its agent span. Then the step's actor is the nearest agent span above it.
  const byId = new Map(rows.map((row) => [str(row["span_id"]), row]));
  const actorOf = (row: Row): string => {
    const own = str(row["agent_name"]);
    const a = attrs(row);
    if (own !== "" && own !== str(a["service.name"]) && own !== str(a["project_name"])) return own;
    let parent = byId.get(str(row["parent_span_id"]));
    for (let depth = 0; parent !== undefined && depth < 50; depth++) {
      if (str(parent["kind"]).toUpperCase() === "AGENT" && str(parent["agent_name"]) !== "") return str(parent["agent_name"]);
      parent = byId.get(str(parent["parent_span_id"]));
    }
    return own;
  };

  const steps: Step[] = ordered.map((row, i) => {
    const kind = str(row["kind"]).toUpperCase() || "CUSTOM";
    const rawStatus = str(row["status"]).toUpperCase();
    const recorded: Step["status"] = rawStatus === "ERROR" ? "ERROR" : rawStatus === "OK" ? "OK" : "UNSET";
    const tool = str(row["tool_name"]);
    const turn = kind === "LLM" ? readMessages(str(row["output_text"])) : null;
    const heard = kind === "LLM" ? userWordsIn(attrs(row)) : "";
    const result = str(row["tool_result"]);
    // A tool can return normally and still say in its reply that it failed. A runs file from a chat
    // log is read that way already (formats.ts); spans get the same test, so the two agree.
    const saidFailed = recorded !== "ERROR" && ACTION_KINDS.has(kind) && resultLooksFailed(unquoted(result), changesSomething(tool || str(row["name"])), tool || str(row["name"]), str(row["tool_args"]));
    const status: Step["status"] = saidFailed ? "ERROR" : recorded;
    return {
      position: i + 1,
      recordedIndex: recordedIndexOf(row),
      batch: batches[i]!,
      spanId: str(row["span_id"]),
      kind,
      name: kind === "TOOL" && tool !== "" ? tool : str(row["name"]) || tool || kind.toLowerCase(),
      actor: actorOf(row),
      status,
      // A status message of one word that only says the call failed ("error") tells less than the reply does.
      error: recorded === "ERROR" ? (ONLY_SAYS_FAILED.test(str(row["status_message"]).trim()) ? "" : str(row["status_message"])) || str(attrs(row)["omega.error"]) || unquoted(result) || str(row["status_message"]) || str(attrs(row)["error.type"]) : "",
      ...(saidFailed ? { saidFailed: true as const } : {}),
      args: str(row["tool_args"]) || (turn?.calls ?? ""),
      result,
      // A recorder that copies a tool's result into the span output has said it once already.
      text: turn ? turn.text : str(row["output_text"]) === result ? "" : str(row["output_text"]),
      ...(heard !== "" ? { heard } : {})
    };
  });

  let declared: Run["declared"] = "unknown";
  let agent = "";
  let task = "";
  for (const row of containers) {
    const a = attrs(row);
    const said = (str(a["omega.status"]) || str(a["firstfault.declared"])).toLowerCase();
    if (/^(failed|error|crashed|aborted|timeout)$/.test(said) || str(row["status"]).toUpperCase() === "ERROR") declared = "failed";
    else if (declared !== "failed" && (/^(succeeded|success|completed|ok)$/.test(said) || (said === "" && str(row["status"]).toUpperCase() === "OK"))) declared = "succeeded";
    if (agent === "" && str(row["parent_span_id"]) === "") agent = str(row["agent_name"]);
    if (task === "") task = str(row["input_text"]) || (str(row["parent_span_id"]) === "" ? str(a["input.value"]) : "");
  }
  if (agent === "") agent = str(containers[0]?.["agent_name"]) || str(stepRows[0]?.["agent_name"]) || "agent";
  if (task === "") task = steps.find((step) => step.kind === "CUSTOM" && step.name === "user")?.text ?? "";

  // OpenTelemetry GenAI traces keep the request and the agent's instructions on the model spans.
  const firstTurn = ordered.find((row) => kindOf(row) === "LLM");
  let instructions = "";
  if (firstTurn) {
    if (task === "") {
      const asked = readMessages(str(attrs(firstTurn)["gen_ai.input.messages"]));
      task = asked?.text || str(firstTurn["input_text"]);
    }
    const given = str(attrs(firstTurn)["gen_ai.system_instructions"]);
    instructions = readMessages(given)?.text ?? "";
    if (instructions === "" && given.startsWith("[{")) {
      try {
        instructions = (JSON.parse(given) as { content?: unknown }[]).map((part) => (typeof part.content === "string" ? part.content : "")).filter(Boolean).join("\n");
      } catch {
        instructions = "";
      }
    }
  }

  // The platform shape keeps the messages a turn was sent as numbered attributes.
  if (firstTurn && instructions === "") {
    const a = attrs(firstTurn);
    const system: string[] = [];
    const user: string[] = [];
    for (let i = 0; i < 50 && a[`llm.input_messages.${i}.message.role`] !== undefined; i++) {
      const role = str(a[`llm.input_messages.${i}.message.role`]);
      const content = str(a[`llm.input_messages.${i}.message.content`]);
      if (content === "") continue;
      if (role === "system" || role === "developer") system.push(content);
      else if (role === "user") user.push(content);
    }
    instructions = system.join("\n");
    if (system.length > 0 && user.length > 0 && (task === "" || task === str(firstTurn["input_text"]))) task = user[0]!;
  }

  // A run that came as a list of messages keeps its instructions where the agent got them: in the
  // system message it opens with. Only the opening counts; a system note in mid-run is not the brief.
  let instructionsStep: number | undefined;
  if (instructions === "") {
    const opening: Step[] = [];
    for (const step of steps) {
      if (step.kind !== "CUSTOM" || (step.name !== "system" && step.name !== "user")) break;
      if (step.name === "system" && step.text.trim() !== "") opening.push(step);
    }
    if (opening.length > 0) {
      instructions = opening.map((step) => step.text).join("\n");
      instructionsStep = opening[0]!.position;
    }
  }

  // OpenTelemetry GenAI tool spans carry the description the tool was offered to the agent with.
  const described = new Map<string, string>();
  for (const row of ordered) {
    const name = str(row["tool_name"]);
    const description = str(attrs(row)["gen_ai.tool.description"]) || str(attrs(row)["tool.description"]);
    if (name !== "" && description !== "" && !described.has(name)) described.set(name, description);
  }

  return {
    id: runId,
    agent,
    declared,
    task,
    ...(instructions !== "" ? { instructions } : {}),
    ...(instructionsStep !== undefined ? { instructionsStep } : {}),
    ...(anyStepIndex ? { stepColumn: true as const } : {}),
    ...(described.size > 0 ? { tools: [...described].map(([name, description]) => ({ name, description })) } : {}),
    steps,
    anomalies,
    rich: steps.some((step) => step.args !== "" || step.result !== "" || step.text !== "")
  };
};

/** Read runs from TrajectDB. With no ids, every run in the given project. */
export const loadRuns = async (db: TrajectDb, runIds: string[]): Promise<Run[]> => {
  const runs: Run[] = [];
  for (let i = 0; i < runIds.length; i += 50) {
    const chunk = runIds.slice(i, i + 50);
    const spans = await db.query(spansQuery(chunk));
    const traces = await db.query(
      `SELECT trace_id, anomalies FROM traces WHERE trace_id IN (${chunk.map(lit).join(", ")})`
    );
    const anomalyOf = new Map<string, string[]>();
    for (const row of traces.rows) {
      anomalyOf.set(str(row["trace_id"]), str(row["anomalies"]).split(",").map((name) => name.trim()).filter(Boolean));
    }
    const byRun = new Map<string, Row[]>();
    for (const row of spans.rows) {
      const id = str(row["trace_id"]);
      if (!byRun.has(id)) byRun.set(id, []);
      byRun.get(id)!.push(row);
    }
    for (const id of chunk) {
      const rows = byRun.get(id);
      if (rows && rows.length > 0) runs.push(buildRun(id, rows, anomalyOf.get(id) ?? []));
    }
  }
  return runs;
};

/** Ids of every run TrajectDB holds, optionally only one project's. */
export const listRunIds = async (db: TrajectDb, projectId?: string): Promise<string[]> => {
  const where = projectId ? ` WHERE project_id = ${lit(projectId)}` : "";
  const result = await db.query(`SELECT DISTINCT trace_id FROM spans${where}`);
  return result.rows.map((row) => str(row["trace_id"])).filter((id) => id !== "").sort();
};
