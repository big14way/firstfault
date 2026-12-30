import { errorClusters, groupFindings, type AgentClusters, type FaultGroup } from "./groups.ts";
import { loadRuns } from "./runs.ts";
import type { TrajectDb } from "./trajectdb.ts";
import type { Finding, Run, Step } from "./types.ts";

/** One step as the report page shows it. Long recorded fields are shortened; the query gets the rest. */
export interface StepView {
  position: number;
  kind: string;
  name: string;
  actor: string;
  status: Step["status"];
  /** Steps the agent issued in the same turn share a batch number. */
  batch: number;
  error: string;
  args: string;
  result: string;
  text: string;
  /** True when a field was shortened for the page. */
  cut: boolean;
}

export interface RunView {
  finding: Finding;
  task: string;
  /** True when the run recorded arguments, results or text, not only names and status. */
  rich: boolean;
  steps: StepView[];
  /** The nearest good run of the same agent, when there is one to compare with. */
  good: { runId: string; steps: StepView[] } | null;
  /** A query that returns this run's steps from TrajectDB. */
  stepsQuery: string;
}

export interface PageData {
  generatedAt: string;
  /** Where the runs came from, in the page's words: a file name, a run, a project. */
  source: string;
  trajectdb: string;
  /** Who read the runs, in words that follow "Read by": the rules alone, or the rules and a model. */
  readBy: string;
  counts: { runs: number; failed: number; unsure: number; clean: number };
  /** Failed runs that share an agent, a first wrong step and a reason. */
  groups: FaultGroup[];
  /** TrajectDB's own clustering of each agent's failed steps. */
  clusters: AgentClusters[];
  runs: RunView[];
}

const FIELD_LIMIT = 1200;

const shorten = (value: string): { value: string; cut: boolean } =>
  value.length <= FIELD_LIMIT
    ? { value, cut: false }
    : { value: `${value.slice(0, Math.floor(FIELD_LIMIT * 0.7))} … ${value.slice(value.length - Math.floor(FIELD_LIMIT * 0.3))}`, cut: true };

export const stepView = (step: Step): StepView => {
  const args = shorten(step.args);
  const result = shorten(step.result);
  const text = shorten(step.text);
  return {
    position: step.position,
    kind: step.kind,
    name: step.name,
    actor: step.actor,
    status: step.status,
    batch: step.batch,
    error: step.error.slice(0, FIELD_LIMIT),
    args: args.value,
    result: result.value,
    text: text.value,
    cut: args.cut || result.cut || text.cut
  };
};

const quoted = (value: string): string => `'${value.replace(/'/g, "''")}'`;

/** Put findings and the runs they are about into the shape the page reads. Runs that failed come first. */
export const assemble = (findings: Finding[], runs: Run[], meta: { source: string; trajectdb: string; readBy: string; generatedAt: string }, clusters: AgentClusters[] = []): PageData => {
  const byId = new Map(runs.map((run) => [run.id, run]));
  const order: Record<Finding["verdict"], number> = { FAILED: 0, UNSURE: 1, CLEAN: 2 };
  const sorted = [...findings].sort((a, b) => order[a.verdict] - order[b.verdict]);
  const views: RunView[] = sorted.map((finding) => {
    const run = byId.get(finding.runId);
    const good = finding.split ? byId.get(finding.split.goodRunId) : undefined;
    return {
      finding,
      task: (run?.task ?? "").slice(0, 600),
      rich: run?.rich ?? false,
      steps: (run?.steps ?? []).map(stepView),
      good: finding.split && good ? { runId: good.id, steps: good.steps.map(stepView) } : null,
      stepsQuery: `SELECT name, kind, tool_name, status, status_message FROM spans WHERE trace_id = ${quoted(finding.runId)} ORDER BY start_ns`
    };
  });
  return {
    ...meta,
    counts: {
      runs: findings.length,
      failed: findings.filter((finding) => finding.verdict === "FAILED").length,
      unsure: findings.filter((finding) => finding.verdict === "UNSURE").length,
      clean: findings.filter((finding) => finding.verdict === "CLEAN").length
    },
    groups: groupFindings(findings),
    clusters,
    runs: views
  };
};

/** Read the runs behind the findings, and the good runs they were compared with, back from TrajectDB. */
export const pageData = async (db: TrajectDb, findings: Finding[], meta: { source: string; trajectdb: string; readBy: string }): Promise<PageData> => {
  const ids = new Set<string>();
  for (const finding of findings) {
    ids.add(finding.runId);
    if (finding.split) ids.add(finding.split.goodRunId);
  }
  const runs = await loadRuns(db, [...ids]);
  return assemble(findings, runs, { ...meta, generatedAt: new Date().toISOString() }, await errorClusters(db, findings));
};
