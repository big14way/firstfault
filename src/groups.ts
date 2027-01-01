import { lit, type TrajectDb } from "./trajectdb.ts";
import type { Finding } from "./types.ts";

/** Failed runs of one agent whose first wrong step is the same step, found for the same reason. */
export interface FaultGroup {
  agent: string;
  /** Name of the first wrong step. */
  step: string;
  /** The rule that found it, or "content" when the investigator's reading did. */
  kind: string;
  runIds: string[];
}

/** One group of error steps as TrajectDB's own CLUSTER FAILURES reports it. */
export interface ErrorCluster {
  label: string;
  /** Error steps in the cluster. */
  steps: number;
  runs: number;
  tools: string;
  sample: string;
}

export interface AgentClusters {
  agent: string;
  query: string;
  clusters: ErrorCluster[];
}

const KIND_WORDS: Record<string, string> = {
  retry_loop: "failed, was retried and never succeeded",
  unrecovered_error: "failed and was never made good",
  step_error: "failed",
  prerequisite_skipped: "ran without the step good runs do first",
  repeated_action: "was done more than once",
  ruled_out_step: "is a step the instructions rule out",
  unsourced_value: "was given a value found nowhere earlier in the run",
  unsourced_answer: "told the user a reference found nowhere earlier in the run",
  reply_about_another: "answered about another thing than it was asked about",
  unusual_reply: "went on after an answer no good run got",
  no_progress_loop: "was repeated without getting anywhere",
  follow_up_missing: "is where the run stopped short",
  ended_early: "is where the run stopped short",
  no_last_word: "is where the record of the run ends",
  content: "was wrong in what it said or did"
};

export const kindOf = (finding: Finding): string => {
  if (finding.decidedBy !== "rules") return "content";
  const at = finding.firstWrongStep?.position;
  return finding.signals.find((signal) => signal.position === at && signal.rule !== "declared_failed")?.rule ?? "rules";
};

export const kindWords = (kind: string): string => KIND_WORDS[kind] ?? "went wrong";

/** Group the failed runs that share an agent, a first wrong step and a reason. Largest group first; single runs are left out. */
export const groupFindings = (findings: Finding[]): FaultGroup[] => {
  const groups = new Map<string, FaultGroup>();
  for (const finding of findings) {
    if (finding.verdict !== "FAILED" || finding.firstWrongStep === null) continue;
    const kind = kindOf(finding);
    const key = `${finding.agent}\u0000${finding.firstWrongStep.name}\u0000${kind}`;
    const group = groups.get(key) ?? { agent: finding.agent, step: finding.firstWrongStep.name, kind, runIds: [] };
    group.runIds.push(finding.runId);
    groups.set(key, group);
  }
  return [...groups.values()].filter((group) => group.runIds.length > 1).sort((a, b) => b.runIds.length - a.runIds.length);
};

/** The most run ids one cross-check query names. */
const MAX_CLUSTER_RUNS = 200;

/**
 * Ask TrajectDB to cluster the error steps in each agent's failed runs. A cross-check the engineer can rerun.
 * The runs are named by id. Recorders disagree on what a step carries as its agent name (Omega's own sink
 * writes the agent, its OpenTelemetry export writes the service), and a run's id is the same in both.
 */
export const errorClusters = async (db: TrajectDb, findings: Finding[]): Promise<AgentClusters[]> => {
  const failed = findings.filter((finding) => finding.verdict === "FAILED" && finding.agent !== "");
  const agents = [...new Set(failed.map((finding) => finding.agent))];
  const out: AgentClusters[] = [];
  for (const agent of agents.slice(0, 8)) {
    const ids = failed.filter((finding) => finding.agent === agent).map((finding) => finding.runId).slice(0, MAX_CLUSTER_RUNS);
    const query = `CLUSTER FAILURES WHERE trace_id IN (${ids.map(lit).join(", ")})`;
    try {
      const result = await db.query(query);
      const clusters = result.rows.map((row) => ({
        label: String(row["root_cause_label"] ?? ""),
        steps: Number(row["count"] ?? 0),
        runs: Number(row["distinct_traces"] ?? 0),
        tools: String(row["top_tools"] ?? ""),
        sample: String(row["sample_error"] ?? "").replace(/\s+/g, " ").slice(0, 200)
      }));
      if (clusters.length > 0) out.push({ agent, query, clusters });
    } catch {
      // A TrajectDB without CLUSTER FAILURES still gets the rest of the report.
    }
  }
  return out;
};

const short = (id: string): string => (id.length > 14 ? `${id.slice(0, 12)}…` : id);

/** The groups as plain lines for a terminal. Empty when no fault repeats. */
export const groupLines = (groups: FaultGroup[], clusters: AgentClusters[]): string[] => {
  if (groups.length === 0) return [];
  const lines = ["Same fault in several runs"];
  for (const group of groups) {
    lines.push(`  ${group.runIds.length} runs of ${group.agent}: ${group.step} ${kindWords(group.kind)}  (${group.runIds.slice(0, 4).map(short).join(", ")}${group.runIds.length > 4 ? ", …" : ""})`);
  }
  for (const item of clusters) {
    lines.push(`  TrajectDB's own grouping of the error steps in ${item.agent}'s failed runs: ${item.clusters.map((cluster) => `${cluster.tools || cluster.label} (${cluster.runs} runs)`).join(", ")}`);
    lines.push(`  Check it yourself: ${item.query}`);
  }
  return lines;
};
