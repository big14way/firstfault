/** One recorded step of a run, in the order it happened. */
export interface Step {
  /** Place in the run, counted from 1. */
  position: number;
  /** The step number the recorder wrote (step_index or omega.step_index), when it wrote one. */
  recordedIndex: number | null;
  /** Steps the agent issued in the same turn (parallel tool calls) share a batch number. */
  batch: number;
  spanId: string;
  /** TOOL, LLM, AGENT, RETRIEVER, GUARDRAIL, HANDOFF ... as recorded. */
  kind: string;
  /** Tool name for a tool step, otherwise the span name. */
  name: string;
  /** Who acted: the agent or speaker recorded on the step. */
  actor: string;
  status: "OK" | "ERROR" | "UNSET";
  /** Error text, when the recorder kept it. */
  error: string;
  /**
   * The recorder marked the call as successful, but its reply says it failed
   * ({"ok": false}, {"error": "…"}, "Error: …"). Such a step counts as failed: status is ERROR here,
   * and the reply stays in result.
   */
  saidFailed?: true;
  /** Recorded payloads. Empty strings when the recorder kept none. */
  args: string;
  result: string;
  text: string;
  /**
   * What the user had said by this step, where a model step records the messages it was sent
   * (OpenTelemetry GenAI traces keep the whole exchange on each turn). Not set otherwise.
   */
  heard?: string;
}

export interface Run {
  id: string;
  agent: string;
  /** What the run itself said about how it ended. */
  declared: "succeeded" | "failed" | "unknown";
  /** The task or question, when recorded. */
  task: string;
  /** The instructions the agent was running under, when the trace recorded them. */
  instructions?: string;
  /** Set when the instructions are a step of the run itself (its opening system message): that step's position. */
  instructionsStep?: number;
  /**
   * Set when TrajectDB's step_index column holds the recorder's step numbers for this run. Many
   * recorders leave it at 0 for every step, and a printed query then leaves the column out.
   */
  stepColumn?: true;
  /** What each tool the run called said about itself, as the agent was shown it, when the trace recorded that. */
  tools?: { name: string; description: string }[];
  steps: Step[];
  /** Anomaly names TrajectDB attached to the run. */
  anomalies: string[];
  /** True when at least one step carries arguments, results or text. */
  rich: boolean;
}

/** A span as TrajectDB's batch endpoint accepts it. Only the fields Firstfault writes. */
export interface SpanInput {
  trace_id: string;
  span_id: string;
  parent_span_id?: string;
  project_id?: string;
  agent_name?: string;
  name: string;
  kind: string;
  status?: string;
  status_message?: string;
  step_index?: number;
  start_ns?: number;
  end_ns?: number;
  tool_name?: string;
  tool_args?: string;
  tool_result?: string;
  output_text?: string;
  input_messages?: { role: string; content: string }[];
  model?: string;
  attributes?: Record<string, string | number | boolean>;
}

export type Verdict = "FAILED" | "UNSURE" | "CLEAN";

export interface Evidence {
  /** Position of the step the evidence comes from. */
  position: number;
  /** Words copied from the step, or a fact about its recorded fields. */
  quote: string;
  /** Which recorded field the quote is in. */
  field: "error" | "result" | "args" | "text" | "status" | "name";
  /** The step number the second check gave, when its words were found in the step next to that one. */
  named?: number;
}

export interface Signal {
  rule: string;
  /** Position of the first step this rule points at. */
  position: number;
  /** Hard signals make a run FAILED alone; soft ones only UNSURE. */
  strength: "hard" | "soft";
  summary: string;
  evidence: Evidence[];
  /** The TrajectDB query that shows the same thing in this run, for the engineer to rerun. */
  query: string;
  /** For a comparison with good runs: the query that lists the runs of the agent that do take the step. */
  usualQuery?: string;
  /**
   * What the rule says beyond where: "without verify_seal", "same arguments". Two findings of one
   * rule at one step are the same fault only when this matches too.
   */
  about?: string;
  /** Set when an engineer confirmed the same fault (agent, rule, what it is about, step) on another run. */
  confirmedBefore?: { times: number; firstRunId: string };
}

export interface Split {
  goodRunId: string;
  /** Position in the failed run where it stops matching the good run. */
  position: number | null;
  /** True when the two runs take the same steps in the same order from first to last: the fault is not in the order of steps. */
  sameSteps?: boolean;
  /** How many good runs of this agent were compared. */
  poolSize: number;
  /** True when the run compared with is one the check itself marks unsure, because no run it calls clean could be used. */
  unsure?: true;
  rows: { op: string; a: string; b: string; stepA: number | null; stepB: number | null; detail: string }[];
  query: string;
}

export interface Finding {
  runId: string;
  /** The id the input file gave the run, when it is stored and checked under another (case/01 as case-01). An answer key will use this one. */
  sourceId?: string;
  agent: string;
  verdict: Verdict;
  /** Null when the run is clean. */
  firstWrongStep: { position: number; recordedIndex: number | null; spanId: string; name: string; actor: string } | null;
  cause: string;
  signals: Signal[];
  split: Split | null;
  stepCount: number;
  /** "rules", or the model whose reading of the content decided it. */
  decidedBy: string;
  /** Quotes from the record that back the finding. Each one was found in the step it names. */
  evidence: Evidence[];
  /** Where the failure showed, when that is later than where it began. */
  surfacedAt: { position: number; summary: string } | null;
  /** The investigator's own confidence, when it decided. */
  confidence: number | null;
  /** Set when a model was asked for but could not be reached; the finding then rests on the rules alone. */
  modelError?: string;
  /** This run's recorded instructions are not the ones most good runs of the agent ran under. */
  instructionsDiffer?: true;
  /** What reading this run cost, when a model was used: requests made, tokens read (some from cache) and written. */
  modelUse?: { requests: number; input: number; output: number; cached: number };
  /** What the second check said about a finding the investigator made, when one was run. */
  challenge?: { stands: "yes" | "no"; effect?: "wrong_change" | "not_done" | "wrong_answer" | "process_only" | null; reason: string; evidence: Evidence[] };
}
