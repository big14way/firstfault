import type { SpanInput } from "./types.ts";

export interface QueryResult {
  columns: string[];
  rows: Record<string, unknown>[];
  elapsedMs: number;
}

export class TrajectDbError extends Error {
  readonly status: number;
  readonly sql: string;
  constructor(status: number, body: string, sql: string) {
    super(`TrajectDB answered ${status}: ${body.slice(0, 300)}`);
    this.status = status;
    this.sql = sql;
  }
}

/** Quote a value for use inside a TrajectDB SQL string literal. */
export const lit = (value: string): string => `'${value.replaceAll("'", "''")}'`;

const WRITE_WORDS =
  /^\s*(insert|update|delete|alter|drop|create|truncate|purge|vacuum|backup|restore|archive|apply|promote|refresh|compact|flush|copy|grant|revoke|set)\b/i;

/** True when the statement only reads. The investigator's tools refuse anything else. */
export const isReadOnly = (sql: string): boolean => {
  const trimmed = sql.trim().replace(/;+\s*$/, "");
  if (trimmed.includes(";")) return false;
  return !WRITE_WORDS.test(trimmed);
};

/** A thin client for one TrajectDB server over its HTTP API. */
export class TrajectDb {
  readonly baseUrl: string;
  private readonly apiKey: string | undefined;
  /** Every statement sent, newest last, so a report can show its own queries. */
  readonly sent: string[] = [];

  constructor(baseUrl: string, apiKey?: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.apiKey = apiKey;
  }

  private headers(): Record<string, string> {
    return {
      "content-type": "application/json",
      ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {})
    };
  }

  async healthy(): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/healthz`, { signal: AbortSignal.timeout(4000) });
      return res.ok;
    } catch {
      return false;
    }
  }

  async query(sql: string): Promise<QueryResult> {
    this.sent.push(sql);
    const res = await fetch(`${this.baseUrl}/api/v1/query`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ sql }),
      signal: AbortSignal.timeout(120_000)
    });
    const body = await res.text();
    if (!res.ok) throw new TrajectDbError(res.status, body, sql);
    const parsed = JSON.parse(body) as { columns?: string[]; rows?: Record<string, unknown>[]; elapsed_ms?: number };
    return { columns: parsed.columns ?? [], rows: parsed.rows ?? [], elapsedMs: parsed.elapsed_ms ?? 0 };
  }

  /** Run a statement only if it reads. Used by the investigator's tools. */
  async readOnly(sql: string): Promise<QueryResult> {
    if (!isReadOnly(sql)) throw new Error("Firstfault's investigator may only read from TrajectDB.");
    return this.query(sql);
  }

  /** Write spans in batches the server accepts. */
  async ingest(spans: SpanInput[], batchSize = 2000): Promise<number> {
    let written = 0;
    for (let i = 0; i < spans.length; i += batchSize) {
      const chunk = spans.slice(i, i + batchSize);
      const res = await fetch(`${this.baseUrl}/api/v1/spans/batch`, {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify({ spans: chunk }),
        signal: AbortSignal.timeout(120_000)
      });
      if (!res.ok) throw new TrajectDbError(res.status, await res.text(), "POST /api/v1/spans/batch");
      written += chunk.length;
    }
    return written;
  }

  /** Send an OpenTelemetry JSON export as it is; TrajectDB reads OTLP itself. */
  async ingestOtlp(body: unknown): Promise<void> {
    const res = await fetch(`${this.baseUrl}/v1/traces`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000)
    });
    if (!res.ok) throw new TrajectDbError(res.status, await res.text(), "POST /v1/traces");
  }

  async putScores(scores: Record<string, unknown>[]): Promise<void> {
    const res = await fetch(`${this.baseUrl}/api/v1/scores`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ scores }),
      signal: AbortSignal.timeout(60_000)
    });
    if (!res.ok) throw new TrajectDbError(res.status, await res.text(), "POST /api/v1/scores");
  }
}
