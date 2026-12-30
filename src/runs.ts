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
  "step_index, start_ns, tool_args, tool_result, output_text, input_text, attributes";

export const spansQuery = (runIds: string[]): string =>
  `SELECT ${SPAN_COLUMNS} FROM spans WHERE trace_id IN (${runIds.map(lit).join(", ")}) ORDER BY trace_id, start_ns`;

/**
 * OpenTelemetry GenAI traces record a model turn as a list of messages made of parts.
 * Pull the words and the tool calls out of it; anything else is returned as it is.
 */
const readMessages = (raw: string): { text: string; calls: string } | null => {
  if (!raw.startsWith("[{")) return null;
  try {
    const messages = JSON.parse(raw) as { role?: unknown; parts?: unknown; content?: unknown }[];
    const words: string[] = [];
    const calls: { name: unknown; arguments: unknown }[] = [];
    for (const message of messages) {
      if (typeof message.content === "string" && message.content !== "") words.push(message.content);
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
  const bookkeeping = (row: Row): boolean =>
    attrs(row)["omega.event.kind"] !== undefined && str(row["tool_name"]) === "" &&
    str(row["output_text"]) === "" && str(row["tool_result"]) === "" && str(row["tool_args"]) === "";
  const stepRows = rows.filter((row) => !containerIds.has(str(row["span_id"])) && !bookkeeping(row));

  const anyOmegaIndex = stepRows.some((row) => num(attrs(row)["omega.step_index"]) !== null);
  const anyStepIndex = stepRows.some((row) => (num(row["step_index"]) ?? 0) > 0);
  const recordedIndexOf = (row: Row): number | null => {
    if (anyOmegaIndex) return num(attrs(row)["omega.step_index"]);
    if (anyStepIndex) return num(row["step_index"]);
    return null;
  };

  const ordered = [...stepRows].sort((a, b) => {
    const byTime = (num(a["start_ns"]) ?? 0) - (num(b["start_ns"]) ?? 0);
    if (byTime !== 0) return byTime;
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

  const steps: Step[] = ordered.map((row, i) => {
    const kind = str(row["kind"]).toUpperCase() || "CUSTOM";
    const rawStatus = str(row["status"]).toUpperCase();
    const status: Step["status"] = rawStatus === "ERROR" ? "ERROR" : rawStatus === "OK" ? "OK" : "UNSET";
    const tool = str(row["tool_name"]);
    const turn = kind === "LLM" ? readMessages(str(row["output_text"])) : null;
    const result = str(row["tool_result"]);
    return {
      position: i + 1,
      recordedIndex: recordedIndexOf(row),
      batch: batches[i]!,
      spanId: str(row["span_id"]),
      kind,
      name: kind === "TOOL" && tool !== "" ? tool : str(row["name"]) || tool || kind.toLowerCase(),
      actor: str(row["agent_name"]),
      status,
      error: status === "ERROR" ? str(row["status_message"]) || str(attrs(row)["omega.error"]) || unquoted(result) || str(attrs(row)["error.type"]) : "",
      args: str(row["tool_args"]) || (turn?.calls ?? ""),
      result,
      text: turn ? turn.text : str(row["output_text"])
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
    if (task === "") task = str(row["input_text"]);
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

  return {
    id: runId,
    agent,
    declared,
    task,
    ...(instructions !== "" ? { instructions } : {}),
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
