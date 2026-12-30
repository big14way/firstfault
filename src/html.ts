import type { PageData } from "./page.ts";

// The report page: one self-contained HTML file, no network, no framework.
// Everything recorded in a run is untrusted text, so the script only ever sets textContent.

const STYLE = `
:root { --bg:#fbfbfa; --panel:#fff; --ink:#16181d; --muted:#6b7280; --line:#e5e7eb; --bad:#c2410c; --bad-bg:#fff1e8; --warn:#a16207; --warn-bg:#fef9e2; --ok:#15803d; --ok-bg:#ecfdf3; --mono:ui-monospace,SFMono-Regular,Menlo,monospace; }
* { box-sizing:border-box; }
body { margin:0; background:var(--bg); color:var(--ink); font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif; }
header { padding:20px 28px 14px; border-bottom:1px solid var(--line); background:var(--panel); }
header h1 { margin:0; font-size:18px; }
header p { margin:4px 0 0; color:var(--muted); }
main { display:grid; grid-template-columns:340px minmax(0,1fr); min-height:calc(100vh - 86px); }
nav { border-right:1px solid var(--line); background:var(--panel); }
.tabs { display:flex; gap:6px; padding:12px 14px; border-bottom:1px solid var(--line); flex-wrap:wrap; }
.tabs button { border:1px solid var(--line); background:none; border-radius:999px; padding:3px 10px; font:inherit; cursor:pointer; color:var(--muted); }
.tabs button[aria-pressed=true] { background:var(--ink); color:#fff; border-color:var(--ink); }
.runs { list-style:none; margin:0; padding:0; max-height:calc(100vh - 150px); overflow:auto; }
.runs li button { width:100%; text-align:left; border:0; border-bottom:1px solid var(--line); background:none; padding:10px 14px; font:inherit; cursor:pointer; display:grid; gap:2px; }
.runs li button[aria-current=true] { background:#f3f4f6; }
.runs .id { font-family:var(--mono); font-size:12px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.runs .sub { color:var(--muted); font-size:12px; }
.tag { display:inline-block; font-size:11px; font-weight:600; letter-spacing:.04em; padding:1px 7px; border-radius:4px; }
.tag.FAILED { color:var(--bad); background:var(--bad-bg); } .tag.UNSURE { color:var(--warn); background:var(--warn-bg); } .tag.CLEAN { color:var(--ok); background:var(--ok-bg); }
section.detail { padding:22px 28px 60px; min-width:0; }
.detail h2 { margin:0 0 2px; font-size:16px; font-family:var(--mono); font-weight:600; word-break:break-all; }
.lead { font-size:16px; margin:14px 0 4px; }
.why { margin:0 0 14px; max-width:78ch; }
.card { background:var(--panel); border:1px solid var(--line); border-radius:8px; padding:14px 16px; margin:14px 0; }
.card h3 { margin:0 0 8px; font-size:12px; letter-spacing:.06em; text-transform:uppercase; color:var(--muted); }
blockquote { margin:6px 0; padding:6px 10px; border-left:3px solid var(--bad); background:var(--bad-bg); font-family:var(--mono); font-size:12.5px; white-space:pre-wrap; word-break:break-word; }
blockquote.counter { border-color:var(--warn); background:var(--warn-bg); }
.query { display:flex; gap:8px; align-items:flex-start; margin:6px 0; }
.query code { flex:1; font-family:var(--mono); font-size:12px; background:#f3f4f6; border-radius:6px; padding:7px 9px; white-space:pre-wrap; word-break:break-word; }
.query button { border:1px solid var(--line); background:var(--panel); border-radius:6px; padding:5px 10px; font:inherit; cursor:pointer; }
ol.steps { list-style:none; margin:0; padding:0; }
ol.steps li { display:grid; grid-template-columns:34px minmax(0,1fr); gap:10px; padding:7px 8px; border-radius:6px; border:1px solid transparent; }
ol.steps li.wrong { border-color:var(--bad); background:var(--bad-bg); }
ol.steps li.error .name { color:var(--bad); }
ol.steps li.same-turn { margin-top:-6px; }
ol.steps .n { color:var(--muted); font-family:var(--mono); font-size:12px; text-align:right; padding-top:1px; }
ol.steps .name { font-family:var(--mono); font-size:13px; font-weight:600; }
ol.steps .kind { color:var(--muted); font-size:11px; margin-left:6px; }
ol.steps .mark { color:var(--bad); font-weight:600; font-size:12px; margin-left:8px; }
ol.steps .body { color:#374151; font-family:var(--mono); font-size:12px; white-space:pre-wrap; word-break:break-word; margin-top:3px; max-height:9.5em; overflow:auto; }
.split { display:grid; grid-template-columns:1fr 1fr; gap:14px; }
.split h4 { margin:0 0 6px; font-size:12px; color:var(--muted); font-weight:600; }
.split .row { font-family:var(--mono); font-size:12.5px; padding:3px 8px; border-radius:4px; min-height:24px; }
.split .row.diff { background:var(--bad-bg); } .split .row.gap { color:var(--muted); }
.note { color:var(--muted); font-size:12.5px; }
.links { display:flex; flex-wrap:wrap; gap:6px; margin:6px 0 2px; }
.links .link { border:1px solid var(--line); background:var(--panel); border-radius:6px; padding:2px 8px; font:12px var(--mono); cursor:pointer; }
@media (max-width:820px) { main { grid-template-columns:1fr; } nav { border-right:0; border-bottom:1px solid var(--line); } .runs { max-height:240px; } .split { grid-template-columns:1fr; } }
`;

// The page script. It is plain text here so that it ships exactly as written.
const SCRIPT = `
const data = JSON.parse(document.getElementById("data").textContent);
const LED = { wrong_change: "a change was made that should not have been, or with wrong values.", not_done: "something the user asked for was never done.", wrong_answer: "the user was left with wrong information.", process_only: "a required question, check or confirmation was skipped; the changes made were the ones asked for." };
const el = (tag, cls, text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text !== undefined) node.textContent = text; return node; };
const state = { filter: data.counts.failed > 0 ? "FAILED" : "ALL", selected: 0 };
const visible = () => data.runs.map((view, index) => ({ view, index })).filter(({ view }) => state.filter === "ALL" || view.finding.verdict === state.filter);

const copyRow = (query) => {
  const row = el("div", "query");
  row.append(el("code", "", query));
  const button = el("button", "", "Copy");
  button.addEventListener("click", async () => { try { await navigator.clipboard.writeText(query); button.textContent = "Copied"; } catch { button.textContent = "Select and copy"; } setTimeout(() => { button.textContent = "Copy"; }, 1500); });
  row.append(button);
  return row;
};

const stepList = (steps, wrong) => {
  const list = el("ol", "steps");
  let previous = null;
  for (const step of steps) {
    const item = el("li", (step.position === wrong ? "wrong " : "") + (step.status === "ERROR" ? "error " : "") + (previous !== null && previous === step.batch && step.kind === "TOOL" ? "same-turn" : ""));
    item.append(el("div", "n", String(step.position)));
    const main = el("div");
    const head = el("div");
    head.append(el("span", "name", step.name || step.kind), el("span", "kind", step.kind + (step.actor && step.actor !== step.name ? " · " + step.actor : "") + (step.status === "ERROR" ? " · error" : "")));
    if (step.position === wrong) head.append(el("span", "mark", "first wrong step"));
    main.append(head);
    const body = [step.text, step.args && "arguments: " + step.args, step.result && "result: " + step.result, step.error && "error: " + step.error].filter(Boolean).join("\\n");
    if (body) main.append(el("div", "body", body));
    item.append(main);
    list.append(item);
    previous = step.batch;
  }
  return list;
};

const detail = (view) => {
  const f = view.finding;
  const root = el("section", "detail");
  const title = el("div");
  title.append(el("span", "tag " + f.verdict, f.verdict));
  root.append(title, el("h2", "", f.runId), el("div", "note", f.agent + " · " + f.stepCount + " steps · " + (view.rich ? "content recorded" : "names and status only")));
  if (f.verdict === "CLEAN") { root.append(el("p", "lead", "Nothing in the record says this run went wrong.")); }
  else {
    const step = f.firstWrongStep;
    root.append(el("p", "lead", step ? "First wrong step: step " + step.position + " of " + f.stepCount + ", " + step.name : "First wrong step: not located"));
    root.append(el("p", "why", f.cause));
    if (f.verdict === "UNSURE") root.append(el("p", "note", "Not reported as a failure: the evidence is not strong enough to call it."));
  }

  const group = f.verdict === "FAILED" ? data.groups.find((g) => g.runIds.includes(f.runId)) : null;
  if (group) {
    const card = el("div", "card");
    card.append(el("h3", "", "Same fault in " + (group.runIds.length - 1) + " other run" + (group.runIds.length === 2 ? "" : "s")));
    card.append(el("p", "note", group.runIds.length + " runs of " + group.agent + " go wrong at " + group.step + " for the same reason."));
    const links = el("div", "links");
    for (const id of group.runIds) if (id !== f.runId) {
      const link = el("button", "link", id.length > 14 ? id.slice(0, 12) + "…" : id);
      link.title = id;
      link.addEventListener("click", () => { state.filter = "FAILED"; state.selected = data.runs.findIndex((v) => v.finding.runId === id); render(); });
      links.append(link);
    }
    card.append(links);
    const own = data.clusters.find((c) => c.agent === f.agent);
    if (own) { card.append(el("p", "note", "TrajectDB's own grouping of the error steps in this agent's failed runs: " + own.clusters.map((c) => (c.tools || c.label) + " (" + c.runs + " runs)").join(", "))); card.append(copyRow(own.query)); }
    root.append(card);
  }

  const byRules = f.decidedBy === "rules";
  const at = f.firstWrongStep ? f.firstWrongStep.position : null;
  const lead = byRules ? (f.signals.find((s) => s.position === at && s.rule !== "declared_failed") || f.signals.find((s) => s.rule !== "declared_failed")) : null;
  if (f.evidence.length > 0 || lead || at !== null) {
    const card = el("div", "card");
    card.append(el("h3", "", "Evidence, from the record"));
    for (const item of f.evidence) { const quote = el("blockquote", "", item.quote); quote.title = "step " + item.position + ", " + item.field; card.append(el("div", "note", "step " + item.position + " · " + item.field), quote); }
    if (!byRules) card.append(el("p", "note", "Read by " + f.decidedBy + (f.confidence === null ? "" : ", confidence " + f.confidence.toFixed(2)) + ". Every quote was found in the step it names."));
    if (lead && lead.confirmedBefore) card.append(el("p", "note", "Seen before: an engineer confirmed this same fault on " + lead.confirmedBefore.times + " earlier run(s) of this agent."));
    if (f.challenge && f.challenge.stands === "yes") card.append(el("p", "note", "A second check tried to knock this down against the record and could not." + (LED[f.challenge.effect] ? " What it led to: " + LED[f.challenge.effect] : "")));
    if (f.challenge && f.challenge.stands === "no") { card.append(el("p", "note", "A second check found the record does not support it: " + f.challenge.reason)); for (const item of f.challenge.evidence) card.append(el("blockquote", "counter", item.quote)); }
    if (f.modelError) card.append(el("p", "note", "The model could not be reached for this run, so this rests on the rules alone."));
    if (f.surfacedAt) card.append(el("p", "note", "It showed later, at step " + f.surfacedAt.position + ": " + f.surfacedAt.summary));
    card.append(el("div", "note", "Check it yourself in TrajectDB"));
    if (lead) card.append(copyRow(lead.query));
    else if (f.firstWrongStep) card.append(copyRow("SELECT step_index, agent_name, output_text, tool_args, tool_result FROM spans WHERE trace_id = '" + f.runId.replaceAll("'", "''") + "' AND span_id = '" + f.firstWrongStep.spanId + "'"));
    for (const signal of f.signals) if (signal !== lead && signal.rule !== "declared_failed") { card.append(el("p", "note", "Also: " + signal.summary)); card.append(copyRow(signal.query)); }
    root.append(card);
  }

  if (f.split) {
    const card = el("div", "card");
    card.append(el("h3", "", "Against the nearest good run"));
    const where = f.split.position === null ? "This run does the same steps and then stops early." : f.split.position === 1 ? "The two runs differ from the first step." : "The two runs match up to step " + (f.split.position - 1) + " and differ at step " + f.split.position + ".";
    card.append(el("p", "note", where + " Compared with " + f.split.poolSize + " good run(s) of this agent."));
    const grid = el("div", "split");
    const left = el("div"); const right = el("div");
    left.append(el("h4", "", "This run")); right.append(el("h4", "", "Good run " + f.split.goodRunId));
    // Rows are TrajectDB's own DIFF TRAJECTORIES output: SAME, CHANGED, ONLY_A or ONLY_B, with "-" for a gap.
    const label = (value) => (value === "-" ? "" : value.replace(/^d[0-9]+:/, ""));
    for (const row of f.split.rows) {
      const same = row.op === "SAME";
      const status = /status ([A-Z]+) -> ([A-Z]+)/.exec(row.detail);
      const a = label(row.a); const b = label(row.b);
      const one = el("div", "row" + (same ? "" : a ? " diff" : " gap"), a ? a + (status ? "  ·  " + status[1] : "") : "·");
      const two = el("div", "row" + (same ? "" : b ? " diff" : " gap"), b ? b + (status ? "  ·  " + status[2] : "") : "·");
      one.title = row.detail; two.title = row.detail;
      left.append(one); right.append(two);
    }
    grid.append(left, right);
    card.append(grid, copyRow(f.split.query));
    root.append(card);
  }

  const steps = el("div", "card");
  steps.append(el("h3", "", "Steps as recorded"), stepList(view.steps, f.verdict === "CLEAN" ? null : at), copyRow(view.stepsQuery));
  root.append(steps);
  return root;
};

const render = () => {
  const rows = visible();
  if (!rows.some(({ index }) => index === state.selected)) state.selected = rows.length > 0 ? rows[0].index : -1;
  const tabs = document.getElementById("tabs");
  tabs.replaceChildren();
  for (const [key, label, count] of [["FAILED", "Failed", data.counts.failed], ["UNSURE", "Unsure", data.counts.unsure], ["CLEAN", "Clean", data.counts.clean], ["ALL", "All", data.counts.runs]]) {
    const button = el("button", "", label + " " + count);
    button.setAttribute("aria-pressed", String(state.filter === key));
    button.addEventListener("click", () => { state.filter = key; render(); });
    tabs.append(button);
  }
  const list = document.getElementById("runs");
  list.replaceChildren();
  for (const { view, index } of rows) {
    const f = view.finding;
    const item = el("li");
    const button = el("button");
    button.setAttribute("aria-current", String(index === state.selected));
    const top = el("div");
    top.append(el("span", "tag " + f.verdict, f.verdict));
    button.append(top, el("div", "id", f.runId), el("div", "sub", f.verdict === "CLEAN" ? f.agent + " · " + f.stepCount + " steps" : f.firstWrongStep ? "step " + f.firstWrongStep.position + " of " + f.stepCount + " · " + f.firstWrongStep.name : "step not located"));
    button.addEventListener("click", () => { state.selected = index; render(); });
    item.append(button);
    list.append(item);
  }
  const holder = document.getElementById("detail");
  holder.replaceChildren(state.selected === -1 ? el("section", "detail", "No runs in this list.") : detail(data.runs[state.selected]));
};
render();
`;

const escapeHtml = (value: string): string => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The whole report as one HTML document. The data goes in as JSON that cannot close its script tag. */
export const reportPage = (data: PageData): string => {
  const json = JSON.stringify(data).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  const summary = `${data.counts.runs} runs checked: ${data.counts.failed} failed, ${data.counts.unsure} unsure, ${data.counts.clean} clean`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Firstfault report</title>
<style>${STYLE}</style>
</head>
<body>
<header>
<h1>Firstfault</h1>
<p>${escapeHtml(summary)} · ${escapeHtml(data.source)} · ${escapeHtml(data.readBy)} · TrajectDB at ${escapeHtml(data.trajectdb)} · ${escapeHtml(data.generatedAt)}</p>
</header>
<main>
<nav><div class="tabs" id="tabs"></div><ul class="runs" id="runs"></ul></nav>
<div id="detail"></div>
</main>
<script type="application/json" id="data">${json}</script>
<script>${SCRIPT}</script>
</body>
</html>
`;
};
