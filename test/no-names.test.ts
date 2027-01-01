import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// The rules must hold for agents they have never seen, so nothing in src/ may name a tool or an
// agent of the recorded samples. This reads every name the sample files use and looks for each in src/.
const namesIn = (value: unknown, tools: Set<string>, agents: Set<string>): void => {
  if (Array.isArray(value)) {
    for (const item of value) namesIn(item, tools, agents);
    return;
  }
  if (typeof value !== "object" || value === null) return;
  const row = value as Record<string, unknown>;
  for (const [key, inner] of Object.entries(row)) {
    if ((key === "tool_name" || key === "tool") && typeof inner === "string") tools.add(inner);
    if ((key === "agent_name" || key === "agent") && typeof inner === "string") agents.add(inner);
    if (key === "function" && typeof inner === "object" && inner !== null && typeof (inner as Record<string, unknown>)["name"] === "string") tools.add((inner as Record<string, unknown>)["name"] as string);
    namesIn(inner, tools, agents);
  }
  // A call written as a block in a message's content, or as a part.
  if (row["type"] === "tool_use" && typeof row["name"] === "string") tools.add(row["name"]);
  const asked = row["functionCall"];
  if (typeof asked === "object" && asked !== null && typeof (asked as Record<string, unknown>)["name"] === "string") tools.add((asked as Record<string, unknown>)["name"] as string);
  // OpenTelemetry attributes: {"key": "gen_ai.tool.name", "value": {"stringValue": "..."}}.
  const attribute = typeof row["key"] === "string" ? row["key"] : "";
  const held = (row["value"] as Record<string, unknown> | undefined)?.["stringValue"];
  if (typeof held === "string" && /(^|\.)tool\.name$/.test(attribute)) tools.add(held);
  if (typeof held === "string" && /(^|\.)agent\.name$/.test(attribute)) agents.add(held);
};

test("no tool or agent name from the sample runs is in src/", () => {
  const tools = new Set<string>();
  const agents = new Set<string>();
  for (const file of readdirSync("samples").filter((name) => name.endsWith(".json"))) namesIn(JSON.parse(readFileSync(join("samples", file), "utf8")), tools, agents);
  assert.ok(tools.size >= 40, `expected the samples' tool names, found ${tools.size}`);
  assert.ok(agents.has("RefundDesk") && agents.has("FilingClerk"));
  const source = readdirSync("src").filter((name) => name.endsWith(".ts")).map((name) => readFileSync(join("src", name), "utf8")).join("\n");
  const whole = (name: string): RegExp => new RegExp(`(?<![A-Za-z0-9_])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_])`);
  assert.deepEqual([...tools, ...agents].filter((name) => whole(name).test(source)), []);
});
